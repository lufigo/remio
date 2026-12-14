import RemioCore
import SwiftUI

extension NSAttributedString.Key {
    /// `NoteParaInfo` on every character of a paragraph: what the layout fragment draws around its text.
    nonisolated static let notePara = NSAttributedString.Key("cz.remio.notePara")
    /// On the characters of an inline atom (mention, link to a note, ...): they are not edited as text.
    nonisolated static let noteAtom = NSAttributedString.Key("cz.remio.noteAtom")
}

/// What a paragraph needs drawn besides its text: list marker, quote bar, code or callout background, or the whole
/// block when it has no text (rule, image, attachment, table).
nonisolated struct NoteParaInfo: Hashable, Sendable {
    enum Leaf: Hashable {
        case rule
        case chip(symbol: String, label: String)
        case table(rows: [[String]])
        /// A loaded image of the note (`NoteImages`), drawn to the width of the text.
        case picture(id: String, size: CGSize)
    }

    var marker: NotePara.Marker?
    var markerX: CGFloat = 0
    var quoteXs: [CGFloat] = []
    var code = false
    var callout: String?
    var leaf: Leaf?
    var checked = false
    var fontSize: CGFloat = 17
}

/// Turns the editor's flat text (`NoteFlow`) into attributed text: fonts by block, marks, list indents, atoms as chips.
@MainActor
struct NoteTextRenderer {
    nonisolated static let listIndent: CGFloat = 28
    static let quoteIndent: CGFloat = 18
    static let leafHeight: CGFloat = 44
    static let maxImageHeight: CGFloat = 420

    #if canImport(UIKit)
    var traits: UITraitCollection?
    #endif
    /// The width of the text, for sizing images.
    var width: CGFloat = 320
    /// Space under the title, where the property pills sit.
    var titleGap: CGFloat = 0

    func font(_ style: PFont.TextStyle, bold: Bool = false) -> PFont {
        #if canImport(UIKit)
        let base = UIFont.preferredFont(forTextStyle: style, compatibleWith: traits)
        #else
        let base = NSFont.preferredFont(forTextStyle: style)
        #endif
        return bold ? base.adding(bold: true, italic: false) : base
    }

    func blockFont(_ p: NotePara, first: Bool) -> PFont {
        // the first line takes its own style like any other (D-080); Heading 1 is what looks like the title
        switch p.block {
        case .heading(let l): return l == 1 ? font(.title1, bold: true) : l == 2 ? font(.title2, bold: true) : font(.title3, bold: true)
        case .code: return PFont.monospacedSystemFont(ofSize: font(.body).pointSize * 0.94, weight: .regular)
        case .summary: return font(.headline)
        default: return font(.body)
        }
    }

    func render(_ flow: NoteFlow) -> NSAttributedString {
        let out = NSMutableAttributedString()
        let firstText = flow.paras.firstIndex(where: \.isText)
        for (i, p) in flow.paras.enumerated() {
            if i > 0 { out.append(NSAttributedString(string: "\n", attributes: paragraphAttributes(flow.paras[i - 1], first: i - 1 == firstText))) }
            out.append(render(p, first: i == firstText))
        }
        return out
    }

    func paragraphAttributes(_ p: NotePara, first: Bool) -> [NSAttributedString.Key: Any] {
        let f = blockFont(p, first: first)
        var info = NoteParaInfo(marker: p.marker, code: p.block == .code, callout: p.callout, fontSize: f.pointSize)
        let style = NSMutableParagraphStyle()
        var left = CGFloat(p.quote) * Self.quoteIndent + CGFloat(p.indent) * Self.quoteIndent
        for q in 0..<p.quote { info.quoteXs.append(CGFloat(q) * Self.quoteIndent + 2) }
        if p.callout != nil { left += 12; style.tailIndent = -12 }
        if p.listDepth > 0 { left += CGFloat(p.listDepth) * Self.listIndent }
        info.markerX = left - Self.listIndent
        if p.block == .code { left += 12; style.tailIndent = -12 }
        style.firstLineHeadIndent = left
        style.headIndent = left
        style.paragraphSpacing = p.listDepth > 0 ? 4 : 8
        if first { style.paragraphSpacing += titleGap }
        switch p.block {
        case .heading: style.paragraphSpacingBefore = first ? 0 : 6
        case .code: style.paragraphSpacingBefore = 4; style.paragraphSpacing = 12
        default: break
        }
        if case .task(let checked, _) = p.marker { info.checked = checked }
        if !p.isText {
            switch p.block {
            case .rule: info.leaf = .rule
            case .image(let alt, let src):
                if let id = NoteFiles.id(fromSrc: src), let img = NoteImages.shared.image(id) {
                    let w = min(img.size.width, max(width - 4, 40))
                    let h = min(img.size.height * w / max(img.size.width, 1), Self.maxImageHeight)
                    info.leaf = .picture(id: id, size: CGSize(width: w, height: h))
                } else {
                    info.leaf = .chip(symbol: "photo", label: alt.isEmpty ? String(localized: "Image") : alt)
                }
            case .attachment(let name): info.leaf = .chip(symbol: "paperclip", label: name)
            case .embed(let url): info.leaf = .chip(symbol: "link", label: url)
            case .table(let rows): info.leaf = .table(rows: rows)
            default: info.leaf = .chip(symbol: "square.dashed", label: "")
            }
            let height: CGFloat = switch info.leaf {
            case .rule: 24
            case .table(let rows): CGFloat(max(rows.count, 1)) * (font(.subheadline).noteLineHeight + 14) + 8
            case .picture(_, let size): size.height + 12
            default: Self.leafHeight
            }
            style.minimumLineHeight = height
            style.maximumLineHeight = height
        }
        return [.font: f, .paragraphStyle: style, .notePara: info, .foregroundColor: PColor.noteText]
    }

    private func render(_ p: NotePara, first: Bool) -> NSAttributedString {
        var base = paragraphAttributes(p, first: first)
        let checked = (base[.notePara] as? NoteParaInfo)?.checked == true
        if checked {
            base[.foregroundColor] = PColor.noteSecondary
            base[.strikethroughStyle] = NSUnderlineStyle.single.rawValue
        }
        guard p.isText else {
            var a = base
            a[.foregroundColor] = PColor.clear
            return NSAttributedString(string: p.text, attributes: a)
        }
        let out = NSMutableAttributedString()
        for part in p.parts {
            if let atom = part.atom {
                var a = base
                if atom.tag != "hardBreak" {
                    a[.foregroundColor] = PColor.noteAccent
                    a[.backgroundColor] = PColor.noteAccent.withAlphaComponent(0.12)
                    a[.noteAtom] = atom.tag
                }
                out.append(NSAttributedString(string: NoteSchema.atomLabel(atom), attributes: a))
                continue
            }
            for r in part.runs {
                let shown = r.text.replacingOccurrences(of: "\n", with: NoteFlow.lineBreak)
                out.append(NSAttributedString(string: shown, attributes: attributes(base, r.marks)))
            }
        }
        if out.length == 0 { return NSAttributedString(string: "", attributes: base) }
        return out
    }

    /// The attributes of text with `marks` in a paragraph with `base` attributes (also what typing there uses).
    func attributes(_ base: [NSAttributedString.Key: Any], _ marks: [String: JSONValue]) -> [NSAttributedString.Key: Any] {
        var a = base
        guard var f = base[.font] as? PFont else { return a }
        let bold = marks["bold"] != nil, italic = marks["italic"] != nil
        if marks["code"] != nil {
            f = PFont.monospacedSystemFont(ofSize: f.pointSize * 0.94, weight: bold || f.isBold ? .semibold : .regular)
            a[.backgroundColor] = PColor.noteFill
        } else if bold || italic {
            f = f.adding(bold: bold, italic: italic)
        }
        a[.font] = f
        if marks["underline"] != nil || marks["link"] != nil { a[.underlineStyle] = NSUnderlineStyle.single.rawValue }
        if marks["strike"] != nil { a[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }
        if marks["link"] != nil { a[.foregroundColor] = PColor.noteAccent }
        if marks["highlight"] != nil { a[.backgroundColor] = PColor.systemYellow.withAlphaComponent(0.35) }
        return a
    }
}

/// Draws what a paragraph's text does not: the list marker (bullet, number, checkbox), quote bars, code and callout
/// backgrounds, and blocks without text.
nonisolated final class NoteLayoutFragment: NSTextLayoutFragment, @unchecked Sendable {
    var info: NoteParaInfo?
    /// What the empty line after this paragraph draws when it ends the note.
    var trailing: NoteParaInfo?

    /// The text container's width: backgrounds and leaves span it from its left edge.
    private var containerWidth: CGFloat { textLayoutManager?.textContainer?.size.width ?? layoutFragmentFrame.maxX }

    /// TextKit 2 puts an indented paragraph's fragment at its indent; markers and bars are drawn left of it.
    override var renderingSurfaceBounds: CGRect {
        // a little past the container and the line, so a checklist ring pulsing out of its box is not cut off (NotePulse)
        super.renderingSurfaceBounds.union(CGRect(x: -layoutFragmentFrame.minX - 12, y: -10, width: containerWidth + 12, height: layoutFragmentFrame.height + 20))
    }

    override func draw(at point: CGPoint, in context: CGContext) {
        if let info { decorate(info, at: point, in: context) }
        if let trailing, trailing.marker != nil, textLineFragments.count > 1, let last = textLineFragments.last {
            NoteDraw.push(context)
            var line = last.typographicBounds.offsetBy(dx: 0, dy: point.y)
            line.origin.x = point.x - layoutFragmentFrame.minX
            drawMarker(trailing.marker!, trailing, line: line)
            NoteDraw.pop()
        }
        super.draw(at: point, in: context)
    }

    /// The first line's box in the fragment, for placing the marker.
    private var firstLine: CGRect {
        textLineFragments.first?.typographicBounds ?? CGRect(x: 0, y: 0, width: 0, height: layoutFragmentFrame.height)
    }

    private func decorate(_ info: NoteParaInfo, at point: CGPoint, in ctx: CGContext) {
        let edge = point.x - layoutFragmentFrame.minX
        let frame = CGRect(x: edge, y: point.y, width: containerWidth, height: layoutFragmentFrame.height)
        NoteDraw.push(ctx)
        defer { NoteDraw.pop() }
        if let kind = info.callout {
            let color = kind == "warning" ? PColor.systemOrange : PColor.noteAccent
            NoteDraw.fill(frame, color.withAlphaComponent(0.12))
        }
        if info.code {
            NoteDraw.fill(CGRect(x: frame.minX, y: frame.minY, width: frame.width, height: max(0, frame.height - 6)), .noteFill, radius: 8)
        }
        for x in info.quoteXs {
            NoteDraw.fill(CGRect(x: edge + x, y: frame.minY, width: 3, height: frame.height), .noteTertiary, radius: 1.5)
        }
        // the line's own x already includes the paragraph's indent: markers are placed from the fragment's edge
        var line = firstLine.offsetBy(dx: 0, dy: point.y)
        line.origin.x = edge
        if let marker = info.marker { drawMarker(marker, info, line: line) }
        if let leaf = info.leaf {
            let left = max(info.markerX + NoteTextRenderer.listIndent, 0)
            drawLeaf(leaf, info, in: CGRect(x: edge + left, y: frame.minY, width: frame.width - left, height: line.height))
        }
    }

    private func drawMarker(_ marker: NotePara.Marker, _ info: NoteParaInfo, line: CGRect) {
        let box = CGRect(x: line.minX + info.markerX, y: line.minY, width: NoteTextRenderer.listIndent - 6, height: line.height)
        switch marker {
        case .bullet, .ordered:
            let s = if case .ordered(let n) = marker { "\(n)." } else { "•" }
            let font = PFont.monospacedDigitSystemFont(ofSize: info.fontSize, weight: .regular)
            let a: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: PColor.noteSecondary]
            let size = (s as NSString).size(withAttributes: a)
            (s as NSString).draw(at: CGPoint(x: box.maxX - size.width, y: box.midY - size.height / 2), withAttributes: a)
        case .task(let checked, _):
            let name = checked ? "checkmark.circle.fill" : "circle"
            let color = checked ? PColor.noteAccent : PColor.noteSecondary
            guard let img = PImage.noteSymbol(name, pointSize: info.fontSize * 1.1, color: color) else { return }
            var rect = CGRect(x: box.maxX - img.size.width, y: box.midY - img.size.height / 2, width: img.size.width, height: img.size.height)
            // just ticked: the check pops in with a little overshoot and a ring pulses out (NotePulse)
            if checked, case .task(_, let item) = marker, let p = NotePulse.shared.progress(item) {
                let pop = min(p / 0.6, 1), over = 1 + 0.12 * sin(pop * .pi)
                let s = (0.7 + 0.3 * pop) * over
                let ring = rect.insetBy(dx: -rect.width * 0.45 * p, dy: -rect.height * 0.45 * p)
                NoteDraw.stroke(ring, PColor.noteAccent.withAlphaComponent(0.7 * (1 - p)), radius: ring.width / 2, width: 1.5)
                rect = rect.insetBy(dx: rect.width * (1 - s) / 2, dy: rect.height * (1 - s) / 2)
            }
            NoteDraw.image(img, in: rect)
        }
    }

    private func drawLeaf(_ leaf: NoteParaInfo.Leaf, _ info: NoteParaInfo, in rect: CGRect) {
        switch leaf {
        case .picture(let id, let size):
            guard let img = NoteImages.shared.image(id) else { return }
            // the image keeps its proportions inside the box the renderer sized from it
            let scale = min(size.width / max(img.size.width, 1), size.height / max(img.size.height, 1))
            let box = CGRect(x: rect.minX, y: rect.minY + 6, width: img.size.width * scale, height: img.size.height * scale)
            // a picture that just arrived shows through a mask moving down (NoteImages.reveal)
            let shown = NoteImages.shared.reveal(id)
            if shown < 1, let ctx = NoteDraw.current {
                ctx.saveGState()
                ctx.clip(to: CGRect(x: box.minX, y: box.minY, width: box.width, height: box.height * shown))
                NoteDraw.image(img, in: box, radius: 10)
                ctx.restoreGState()
            } else {
                NoteDraw.image(img, in: box, radius: 10)
            }
        case .rule:
            NoteDraw.fill(CGRect(x: rect.minX, y: rect.midY, width: rect.width - 4, height: 1), .noteSeparator)
        case .chip(let symbol, let label):
            let chip = CGRect(x: rect.minX, y: rect.minY + 4, width: min(rect.width - 4, 320), height: rect.height - 8)
            NoteDraw.fill(chip, .noteFill, radius: 10)
            let font = PFont.preferredFont(forTextStyle: .subheadline)
            if let img = PImage.noteSymbol(symbol, pointSize: font.pointSize, color: .noteSecondary) {
                NoteDraw.image(img, in: CGRect(x: chip.minX + 12, y: chip.midY - img.size.height / 2, width: img.size.width, height: img.size.height))
            }
            let a: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: PColor.noteText]
            let textRect = CGRect(x: chip.minX + 40, y: chip.midY - font.noteLineHeight / 2, width: chip.width - 52, height: font.noteLineHeight)
            (label as NSString).draw(with: textRect, options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine], attributes: a, context: nil)
        case .table(let rows):
            let font = PFont.preferredFont(forTextStyle: .subheadline)
            let bold = font.withWeight(.semibold)
            let rowH = font.noteLineHeight + 14
            let cols = max(rows.map(\.count).max() ?? 1, 1)
            let width = rect.width - 4
            let grid = CGRect(x: rect.minX, y: rect.minY + 4, width: width, height: CGFloat(rows.count) * rowH)
            NoteDraw.stroke(grid, .noteSeparator, radius: 6, width: 1)
            for (r, row) in rows.enumerated() {
                let y = grid.minY + CGFloat(r) * rowH
                if r > 0 { NoteDraw.fill(CGRect(x: grid.minX, y: y, width: width, height: 0.5), .noteSeparator) }
                for (c, cell) in row.enumerated() {
                    let x = grid.minX + CGFloat(c) * width / CGFloat(cols)
                    if c > 0, r == 0 { NoteDraw.fill(CGRect(x: x, y: grid.minY, width: 0.5, height: grid.height), .noteSeparator) }
                    let a: [NSAttributedString.Key: Any] = [.font: r == 0 ? bold : font, .foregroundColor: PColor.noteText]
                    (cell as NSString).draw(with: CGRect(x: x + 8, y: y + 7, width: width / CGFloat(cols) - 16, height: font.noteLineHeight),
                                            options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine], attributes: a, context: nil)
                }
            }
        }
    }
}
