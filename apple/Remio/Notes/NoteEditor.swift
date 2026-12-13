import RemioCore
import SwiftUI
import UIKit

/// The note editor (D-076): one `UITextView` with TextKit 2 for the whole note. The document is the truth: typing
/// inside one paragraph is let into the view and then applied to the Yjs document; everything else (Enter, deleting
/// across paragraphs, pasting lines, styles) is applied to the document first and the view shown again from it.
@MainActor @Observable
final class NoteEditorController: NSObject {
    private(set) var editing = false
    private(set) var style: NoteStyle?
    private(set) var marks: Set<NoteMark> = []
    /// The first line, which names the note.
    private(set) var title = ""
    var showFormat = false

    @ObservationIgnored private(set) var document: NoteDocument?
    @ObservationIgnored private(set) var editable = false
    @ObservationIgnored weak var textView: NoteTextView?
    @ObservationIgnored private var shown = NoteFlow([XNode]())
    @ObservationIgnored private var seenVersion = -1
    @ObservationIgnored private var pendingMarks: [String: JSONValue]?
    @ObservationIgnored private var applying = false
    @ObservationIgnored private var remoteWaiting = false
    @ObservationIgnored private var refocus = false
    /// What the last paragraph draws when it is empty (TextKit has no character to carry it).
    @ObservationIgnored nonisolated(unsafe) var trailingInfo: NoteParaInfo?

    func makeView() -> NoteTextView {
        let tv = NoteTextView(frame: .zero, textContainer: nil) // TextKit 2
        tv.textLayoutManager?.delegate = self
        tv.delegate = self
        tv.textContainer.lineFragmentPadding = 0
        tv.alwaysBounceVertical = true
        tv.keyboardDismissMode = .interactive
        tv.allowsEditingTextAttributes = false
        tv.backgroundColor = .systemBackground
        tv.controller = self
        let tap = UITapGestureRecognizer(target: self, action: #selector(tapped(_:)))
        tap.delegate = self
        tv.addGestureRecognizer(tap)
        tv.inputAccessoryView = accessory()
        textView = tv
        return tv
    }

    func update(document: NoteDocument, editable: Bool, header: String?) {
        guard let tv = textView else { return }
        tv.header.text = header
        if self.editable != editable {
            self.editable = editable
            tv.isEditable = editable
        }
        if self.document !== document {
            self.document = document
            shown = NoteFlow([XNode]())
            pendingMarks = nil
            seenVersion = document.sync.version
            if editable { _ = edits { $0.ensureBlock() } }
            show(currentFlow(), select: nil, reset: true)
        } else if document.sync.version != seenVersion {
            seenVersion = document.sync.version
            refresh()
        }
    }

    private func edits<T>(_ f: (NoteEdits) -> T) -> T? {
        guard let document else { return nil }
        return document.session.edit { f(NoteEdits(doc: $0)) }
    }

    private func currentFlow() -> NoteFlow { edits { $0.flow() } ?? NoteFlow([XNode]()) }

    /// The document changed (from the server, or an echo of our own edit): show it, unless a word is being composed.
    func refresh() {
        guard let tv = textView else { return }
        if tv.markedTextRange != nil { remoteWaiting = true; return }
        reconcile()
        show(currentFlow(), select: nil)
    }

    /// Re-renders after a change of text size or appearance.
    func restyle() { show(currentFlow(), select: nil, reset: true, keepSelection: true) }

    // MARK: - Showing

    private func show(_ flow: NoteFlow, select: Int?, reset: Bool = false, keepSelection: Bool = false) {
        guard let tv = textView else { return }
        let old = shown
        shown = flow
        let rendered = NoteTextRenderer(traits: tv.traitCollection).render(flow)
        let trailing = flow.paras.last.flatMap { $0.length == 0 ? NoteTextRenderer(traits: tv.traitCollection).paragraphAttributes($0, first: flow.paras.count == 1)[.notePara] as? NoteParaInfo : nil }
        let trailingChanged = trailing != trailingInfo
        trailingInfo = trailing
        applying = true
        defer { applying = false }
        let storage = tv.textStorage
        if !reset, storage.string == flow.text {
            // same text: only attributes that differ, so the caret, a composed word and the undo stack stay
            storage.beginEditing()
            for (i, p) in flow.paras.enumerated() {
                let r = NSRange(location: p.start, length: p.length + (i < flow.paras.count - 1 ? 1 : 0))
                guard r.length > 0 else { continue }
                let new = rendered.attributedSubstring(from: r)
                if !storage.attributedSubstring(from: r).isEqual(to: new) {
                    new.enumerateAttributes(in: NSRange(location: 0, length: new.length)) { a, sub, _ in
                        storage.setAttributes(a, range: NSRange(location: r.location + sub.location, length: sub.length))
                    }
                }
            }
            storage.endEditing()
            // the empty last line has no characters to carry its style: lay it out again
            if trailingChanged, let m = tv.textLayoutManager { m.invalidateLayout(for: m.documentRange) }
            if let select { tv.selectedRange = NSRange(location: select, length: 0) }
        } else {
            let sel = tv.selectedRange
            let target = select.map { NSRange(location: $0, length: 0) } ?? (keepSelection ? sel : Self.map(sel, from: old.text, to: flow.text))
            storage.setAttributedString(rendered)
            let len = storage.length
            tv.selectedRange = NSRange(location: min(target.location, len), length: min(target.length, len - min(target.location, len)))
            if !keepSelection { tv.undoManager?.removeAllActions() }
            tv.textLayoutManager?.invalidateLayout(for: tv.textLayoutManager!.documentRange)
        }
        tv.placeholder.isHidden = !(flow.paras.count <= 1 && flow.text.isEmpty) || !editable
        title = flow.title
        updateTyping()
        updateState()
    }

    /// Moves a selection over a change made elsewhere (one contiguous edit between the two texts).
    static func map(_ sel: NSRange, from old: String, to new: String) -> NSRange {
        let d = diff(Array(old.utf16), Array(new.utf16), caret: nil)
        func move(_ x: Int) -> Int {
            if x >= d.start + d.removed { return x + d.inserted - d.removed }
            if x > d.start { return d.start + d.inserted }
            return x
        }
        let a = move(sel.location), b = move(sel.location + sel.length)
        return NSRange(location: a, length: max(0, b - a))
    }

    /// The one contiguous edit that turns `old` into `new`: `removed` units at `start` became `inserted` units. With
    /// the caret after the edit known, a repeated letter is placed where it was typed.
    static func diff(_ old: [UInt16], _ new: [UInt16], caret: Int?) -> (start: Int, removed: Int, inserted: Int) {
        var p = 0
        let maxP = min(old.count, new.count, caret ?? Int.max)
        while p < maxP, old[p] == new[p] { p += 1 }
        var s = 0
        let maxS = min(old.count - p, new.count - p, caret.map { new.count - $0 } ?? Int.max)
        while s < maxS, old[old.count - 1 - s] == new[new.count - 1 - s] { s += 1 }
        // never split a surrogate pair
        if p > 0, UTF16.isLeadSurrogate(old[p - 1]) { p -= 1 }
        return (p, old.count - p - s, new.count - p - s)
    }

    /// Applies what the text view holds and the document does not (typing, autocorrection, a composed word).
    private func reconcile() {
        guard let tv = textView else { return }
        let now = tv.textStorage.string
        guard now != shown.text else { return }
        let old = Array(shown.text.utf16), new = Array(now.utf16)
        let d = Self.diff(old, new, caret: tv.selectedRange.location)
        let inserted = String(utf16CodeUnits: Array(new[d.start..<(d.start + d.inserted)]), count: d.inserted)
        let m = pendingMarks
        pendingMarks = nil
        let caret = edits { $0.replace(d.start, d.removed, with: inserted, marks: m) } ?? nil
        let flow = currentFlow()
        show(flow, select: flow.text == now ? nil : caret.flatMap { flow.offset(of: $0) } ?? d.start)
    }

    private func updateTyping() {
        guard let tv = textView, let (i, o) = shown.locate(tv.selectedRange.location) else { return }
        let p = shown.paras[i]
        let r = NoteTextRenderer(traits: tv.traitCollection)
        tv.typingAttributes = r.attributes(r.paragraphAttributes(p, first: i == shown.paras.firstIndex(where: \.isText)),
                                           pendingMarks ?? (p.block == .code ? [:] : p.marks(at: o)))
    }

    private func updateState() {
        guard let tv = textView else { return }
        let sel = tv.selectedRange
        let s = edits { e in (e.style(at: sel.location), NoteMark.allCases.filter { e.has($0, sel.location, sel.length) }) }
        style = s?.0
        if sel.length == 0, let pendingMarks {
            marks = Set(NoteMark.allCases.filter { pendingMarks[$0.rawValue] != nil })
        } else {
            marks = Set(s?.1 ?? [])
        }
    }

    // MARK: - Commands

    func toggle(_ mark: NoteMark) {
        guard editable, let tv = textView else { return }
        let sel = tv.selectedRange
        if sel.length == 0 {
            var m = pendingMarks ?? shown.locate(sel.location).map { shown.paras[$0.index].marks(at: $0.offset) } ?? [:]
            m[mark.rawValue] = m[mark.rawValue] == nil ? .object([:]) : nil
            pendingMarks = m
            updateTyping()
            updateState()
            return
        }
        _ = edits { $0.toggle(mark, sel.location, sel.length) }
        show(currentFlow(), select: nil)
    }

    func setStyle(_ s: NoteStyle) {
        guard editable, let tv = textView else { return }
        let sel = tv.selectedRange
        _ = edits { $0.setStyle(s, sel.location, sel.length) }
        show(currentFlow(), select: nil, keepSelection: true)
    }

    func openFormat() {
        refocus = textView?.isFirstResponder == true
        textView?.resignFirstResponder()
        showFormat = true
    }

    func formatClosed() {
        guard refocus else { return }
        refocus = false
        // the sheet is still going away: the keyboard comes back once it is gone
        Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(350))
            self?.textView?.becomeFirstResponder()
        }
    }

    func endEditing() { textView?.resignFirstResponder() }

    @objc private func tapped(_ g: UITapGestureRecognizer) {
        guard let (item, checked) = taskMarker(at: g.location(in: textView)) else { return }
        _ = edits { $0.setChecked(item: item, checked) }
        show(currentFlow(), select: nil)
    }

    /// The checkbox of a task under the point: the item and its new state.
    private func taskMarker(at point: CGPoint) -> ([Int], Bool)? {
        guard editable, let tv = textView, let lm = tv.textLayoutManager else { return nil }
        let p = CGPoint(x: point.x - tv.textContainerInset.left, y: point.y - tv.textContainerInset.top)
        guard let f = lm.textLayoutFragment(for: p) as? NoteLayoutFragment, let info = f.info,
              case .task(let checked, let item)? = info.marker else { return nil }
        let x = p.x // markers sit at a distance from the container's edge
        let y = p.y - f.layoutFragmentFrame.minY
        let line = f.textLineFragments.first?.typographicBounds.height ?? f.layoutFragmentFrame.height
        guard x >= info.markerX - 10, x <= info.markerX + NoteTextRenderer.listIndent, y <= line + 6 else { return nil }
        return (item, !checked)
    }

    private func accessory() -> UIView {
        let bar = UIToolbar(frame: CGRect(x: 0, y: 0, width: 320, height: 44))
        let aa = UIBarButtonItem(title: "Aa", primaryAction: UIAction { [weak self] _ in self?.openFormat() })
        aa.accessibilityLabel = String(localized: "Text Styles")
        aa.setTitleTextAttributes([.font: UIFont.systemFont(ofSize: 17, weight: .bold)], for: .normal)
        let check = UIBarButtonItem(image: UIImage(systemName: "checklist"), primaryAction: UIAction { [weak self] _ in self?.setStyle(.checklist) })
        check.accessibilityLabel = String(localized: "Checklist")
        let hide = UIBarButtonItem(image: UIImage(systemName: "keyboard.chevron.compact.down"), primaryAction: UIAction { [weak self] _ in self?.endEditing() })
        hide.accessibilityLabel = String(localized: "Hide Keyboard")
        bar.items = [aa, .flexibleSpace(), check, .flexibleSpace(), hide]
        bar.sizeToFit()
        return bar
    }
}

extension NoteEditorController: UITextViewDelegate {
    func textView(_ tv: UITextView, shouldChangeTextIn range: NSRange, replacementText text: String) -> Bool {
        guard editable, !applying else { return false }
        if tv.markedTextRange != nil { return true }
        if remoteWaiting { remoteWaiting = false; refresh() }
        // typing inside one paragraph goes into the view and is applied after; the rest is done on the document
        if pendingMarks == nil, !text.contains("\n"), let (i, o) = shown.locate(range.location), shown.paras[i].isText,
           o + range.length <= shown.paras[i].length {
            return true
        }
        let m = pendingMarks
        pendingMarks = nil
        let caret = edits { $0.replace(range.location, range.length, with: text, marks: m) } ?? nil
        let flow = currentFlow()
        show(flow, select: caret.flatMap { flow.offset(of: $0) } ?? range.location)
        return false
    }

    func textViewDidChange(_ tv: UITextView) {
        guard !applying, tv.markedTextRange == nil else { return }
        reconcile()
        if remoteWaiting { remoteWaiting = false; refresh() }
    }

    func textViewDidChangeSelection(_ tv: UITextView) {
        guard !applying else { return }
        pendingMarks = nil
        updateTyping()
        updateState()
    }

    func textViewDidBeginEditing(_ tv: UITextView) { editing = true }
    func textViewDidEndEditing(_ tv: UITextView) { editing = false }
}

extension NoteEditorController: UIGestureRecognizerDelegate {
    func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool {
        taskMarker(at: g.location(in: textView)) != nil
    }

    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { false }

    /// While editing, the text view's own taps would move the caret first: they wait, and this one fails at once
    /// anywhere but on a checkbox.
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
        other.view === textView && other is UITapGestureRecognizer
    }
}

extension NoteEditorController: NSTextLayoutManagerDelegate {
    nonisolated func textLayoutManager(_ m: NSTextLayoutManager, textLayoutFragmentFor location: any NSTextLocation,
                                       in textElement: NSTextElement) -> NSTextLayoutFragment {
        let f = NoteLayoutFragment(textElement: textElement, range: textElement.elementRange)
        if let p = textElement as? NSTextParagraph {
            let s = p.attributedString
            f.info = s.length > 0 ? s.attribute(.notePara, at: 0, effectiveRange: nil) as? NoteParaInfo : trailingInfo
            // an empty last paragraph is the extra line of the paragraph before it
            if s.string.hasSuffix("\n"), let end = textElement.elementRange?.endLocation,
               end.compare(m.documentRange.endLocation) == .orderedSame {
                f.trailing = trailingInfo
            }
        }
        return f
    }
}

/// The editor's text view: the date above the text, a placeholder for an empty note, the width of a page on iPad,
/// and the iPad shortcuts for marks routed to the document.
final class NoteTextView: UITextView {
    weak var controller: NoteEditorController?
    let header = UILabel()
    let placeholder = UILabel()

    override init(frame: CGRect, textContainer: NSTextContainer?) {
        super.init(frame: frame, textContainer: textContainer)
        setUp()
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    private func setUp() {
        header.font = .preferredFont(forTextStyle: .caption1)
        header.adjustsFontForContentSizeCategory = true
        header.textColor = .secondaryLabel
        header.textAlignment = .center
        addSubview(header)
        placeholder.text = String(localized: "Title")
        placeholder.textColor = .placeholderText
        placeholder.isUserInteractionEnabled = false
        addSubview(placeholder)
        registerForTraitChanges([UITraitPreferredContentSizeCategory.self, UITraitUserInterfaceStyle.self, UITraitHorizontalSizeClass.self]) { (v: NoteTextView, _) in
            v.controller?.restyle()
            v.setNeedsLayout()
        }
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let compact = traitCollection.horizontalSizeClass == .compact
        let side = max(compact ? 20 : 48, (bounds.width - 760) / 2)
        let headerHeight = header.text == nil ? 0 : header.intrinsicContentSize.height
        let inset = UIEdgeInsets(top: 12 + headerHeight + (headerHeight > 0 ? 10 : 0), left: side, bottom: 40, right: side)
        if textContainerInset != inset { textContainerInset = inset }
        header.frame = CGRect(x: 0, y: 12, width: bounds.width, height: headerHeight)
        placeholder.font = UIFont(descriptor: UIFont.preferredFont(forTextStyle: .title1).fontDescriptor.withSymbolicTraits(.traitBold)!, size: 0)
        placeholder.frame = CGRect(x: side, y: inset.top, width: bounds.width - 2 * side, height: placeholder.font.lineHeight)
    }

    // ⌘B, ⌘I, ⌘U from a hardware keyboard and the edit menu change the document, never the view's attributes
    override func toggleBoldface(_ sender: Any?) { controller?.toggle(.bold) }
    override func toggleItalics(_ sender: Any?) { controller?.toggle(.italic) }
    override func toggleUnderline(_ sender: Any?) { controller?.toggle(.underline) }

    override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
        if [#selector(toggleBoldface(_:)), #selector(toggleItalics(_:)), #selector(toggleUnderline(_:))].contains(action) {
            return isEditable && selectedRange.length > 0
        }
        return super.canPerformAction(action, withSender: sender)
    }
}

/// SwiftUI host of the editor. `version` changes with every change of the document, so the view refreshes.
struct NoteTextEditor: UIViewRepresentable {
    let controller: NoteEditorController
    let document: NoteDocument
    let version: Int
    let editable: Bool
    let header: String?

    func makeUIView(context: Context) -> NoteTextView { controller.makeView() }

    func updateUIView(_ v: NoteTextView, context: Context) {
        controller.update(document: document, editable: editable, header: header)
    }
}

/// The "Aa" panel (artifact IphoneStyly): marks, then text styles, then lists, quote and callout; the current ones
/// are ticked and a choice applies at once.
struct NoteFormatSheet: View {
    let controller: NoteEditorController
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                Section {
                    HStack(spacing: 8) {
                        markButton(.bold, Text(verbatim: "B").fontWeight(.heavy), "Bold")
                        markButton(.italic, Text(verbatim: "I").italic(), "Italic")
                        markButton(.underline, Text(verbatim: "U").underline(), "Underline")
                        markButton(.strike, Text(verbatim: "S").strikethrough(), "Strikethrough")
                    }
                    .listRowInsets(EdgeInsets(top: 8, leading: 12, bottom: 8, trailing: 12))
                }
                Section {
                    styleRow(.heading1) { Text("Heading 1").font(.title2.bold()) }
                    styleRow(.heading2) { Text("Heading 2").font(.title3.bold()) }
                    styleRow(.heading3) { Text("Heading 3").font(.headline) }
                    styleRow(.body) { Text("Text") }
                    styleRow(.code) { Text("Code").font(.body.monospaced()) }
                }
                Section {
                    styleRow(.bullets) { Label("Bulleted List", systemImage: "list.bullet") }
                    styleRow(.numbered) { Label("Numbered List", systemImage: "list.number") }
                    styleRow(.checklist) { Label("Checklist", systemImage: "checklist") }
                    styleRow(.quote) { Label("Quote", systemImage: "text.quote") }
                    styleRow(.callout) { Label("Callout", systemImage: "info.circle") }
                }
            }
            .navigationTitle("Format")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button { dismiss() } label: { Label("Close", systemImage: "xmark") }
                }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func markButton(_ mark: NoteMark, _ label: Text, _ name: LocalizedStringKey) -> some View {
        let on = controller.marks.contains(mark)
        return Button { controller.toggle(mark) } label: {
            label.font(.title3).frame(maxWidth: .infinity, minHeight: 44)
                .background(on ? Color.accentColor.opacity(0.18) : Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 10))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(name))
        .accessibilityAddTraits(on ? .isSelected : [])
    }

    private func styleRow(_ s: NoteStyle, @ViewBuilder _ label: () -> some View) -> some View {
        Button { controller.setStyle(s) } label: {
            HStack {
                label().foregroundStyle(.primary)
                Spacer()
                if controller.style == s { Image(systemName: "checkmark").foregroundStyle(.tint) }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(controller.style == s ? .isSelected : [])
    }
}
