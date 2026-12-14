import RemioCore
import SwiftUI

/// What the editor's shared core needs from its text view: `UITextView` on iOS (`NoteEditorIOS.swift`), `NSTextView` on
/// the Mac (`NoteEditorMac.swift`), both with TextKit 2 (D-076, D-082). Points are in the view's coordinates.
@MainActor
protocol NoteTextHost: AnyObject {
    var noteStorage: NSTextStorage { get }
    var noteSelection: NSRange { get set }
    /// A word is being composed (marked text): the view must not be touched.
    var noteComposing: Bool { get }
    var noteTyping: [NSAttributedString.Key: Any] { get set }
    var noteFocused: Bool { get }
    var noteEditable: Bool { get set }
    var noteHeader: String? { get set }
    var notePlaceholderHidden: Bool { get set }
    var noteLayout: NSTextLayoutManager? { get }
    /// Where the text container starts in the view.
    var noteTextOrigin: CGPoint { get }
    var noteUndo: UndoManager? { get }
    func noteFocus()
    func noteUnfocus()
    func noteRenderer(titleGap: CGFloat) -> NoteTextRenderer
    func noteShowCursors(_ list: [(NoteCursor, Int)])
    /// The character offset nearest a point.
    func noteOffset(at point: CGPoint) -> Int?
    /// The box of a range of characters.
    func noteRect(for range: NSRange) -> CGRect?
}

/// The note editor (D-076): one text view with TextKit 2 for the whole note. The document is the truth: typing
/// inside one paragraph is let into the view and then applied to the Yjs document; everything else (Enter, deleting
/// across paragraphs, pasting lines, styles) is applied to the document first and the view shown again from it. The
/// logic is shared by iOS and the Mac (D-082); each platform only hosts the view and forwards its events.
@MainActor @Observable
final class NoteEditorController: NSObject {
    private(set) var editing = false
    private(set) var style: NoteStyle?
    private(set) var marks: Set<NoteMark> = []
    /// The first line, which names the note.
    private(set) var title = ""
    var showFormat = false
    /// What the attach and mention buttons ask the note screen to pick; the insert goes where the caret was.
    var request: NoteInsertRequest?
    /// Space under the title for the property pills.
    var titleGap: CGFloat = 0 {
        didSet { if titleGap != oldValue { restyle() } }
    }
    /// Hooks of the note screen: bytes of a note's file, opening another note, opening an image or a file.
    @ObservationIgnored var loadFile: ((String) async -> Data?)?
    @ObservationIgnored var openNote: ((String) -> Void)?
    @ObservationIgnored var openBlock: ((NotePara) -> Void)?

    @ObservationIgnored private(set) var document: NoteDocument?
    @ObservationIgnored private(set) var editable = false
    /// A note just made: the caret goes into its title as soon as it shows, like Apple Notes.
    @ObservationIgnored var focusWhenShown = false
    @ObservationIgnored weak var host: (any NoteTextHost)?
    @ObservationIgnored private var shown = NoteFlow([XNode]())
    @ObservationIgnored private var seenVersion = -1
    @ObservationIgnored private var pendingMarks: [String: JSONValue]?
    @ObservationIgnored private(set) var applying = false
    @ObservationIgnored private var remoteWaiting = false
    @ObservationIgnored private var refocus = false
    @ObservationIgnored private var insertAt = NSRange(location: 0, length: 0)
    /// The selection the Format panel works on: the text view loses focus while the panel is up.
    @ObservationIgnored private var formatRange: NSRange?
    @ObservationIgnored private var loadingImages: Set<String> = []
    @ObservationIgnored private var cursorTask: Task<Void, Never>?
    @ObservationIgnored private var remoteCursors: [NoteCursor] = []
    /// What the last paragraph draws when it is empty (TextKit has no character to carry it).
    @ObservationIgnored nonisolated(unsafe) var trailingInfo: NoteParaInfo?

    func update(document: NoteDocument, editable: Bool, header: String?) {
        guard let tv = host else { return }
        tv.noteHeader = header
        if self.editable != editable {
            self.editable = editable
            tv.noteEditable = editable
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
        if document.sync.cursors != remoteCursors {
            remoteCursors = document.sync.cursors
            layoutCursors()
        }
        if focusWhenShown, editable {
            focusWhenShown = false
            Task { @MainActor [weak tv] in tv?.noteFocus() }
        }
    }

    private func renderer(_ tv: any NoteTextHost) -> NoteTextRenderer { tv.noteRenderer(titleGap: titleGap) }

    private func edits<T>(_ f: (NoteEdits) -> T) -> T? {
        guard let document else { return nil }
        return document.session.edit { f(NoteEdits(doc: $0)) }
    }

    private func currentFlow() -> NoteFlow { edits { $0.flow() } ?? NoteFlow([XNode]()) }

    /// The document changed (from the server, or an echo of our own edit): show it, unless a word is being composed.
    func refresh() {
        guard let tv = host else { return }
        if tv.noteComposing { remoteWaiting = true; return }
        reconcile()
        show(currentFlow(), select: nil)
    }

    /// Re-renders after a change of text size, appearance or width.
    func restyle() { show(currentFlow(), select: nil, reset: true, keepSelection: true) }

    // MARK: - Showing

    private func show(_ flow: NoteFlow, select: Int?, reset: Bool = false, keepSelection: Bool = false) {
        guard let tv = host else { return }
        let old = shown
        shown = flow
        let r = renderer(tv)
        let rendered = r.render(flow)
        let trailing = flow.paras.last.flatMap { $0.length == 0 ? r.paragraphAttributes($0, first: flow.paras.count == 1)[.notePara] as? NoteParaInfo : nil }
        let trailingChanged = trailing != trailingInfo
        trailingInfo = trailing
        applying = true
        defer { applying = false }
        let storage = tv.noteStorage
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
            if trailingChanged, let m = tv.noteLayout { m.invalidateLayout(for: m.documentRange) }
            if let select { tv.noteSelection = NSRange(location: select, length: 0) }
        } else {
            let sel = tv.noteSelection
            let target = select.map { NSRange(location: $0, length: 0) } ?? (keepSelection ? sel : Self.map(sel, from: old.text, to: flow.text))
            storage.setAttributedString(rendered)
            let len = storage.length
            tv.noteSelection = NSRange(location: min(target.location, len), length: min(target.length, len - min(target.location, len)))
            if !keepSelection { tv.noteUndo?.removeAllActions() }
            if let m = tv.noteLayout { m.invalidateLayout(for: m.documentRange) }
        }
        tv.notePlaceholderHidden = !(flow.paras.count <= 1 && flow.text.isEmpty) || !editable
        title = flow.title
        if let r = formatRange, old.text != flow.text { formatRange = Self.map(r, from: old.text, to: flow.text) }
        highlightFormatRange()
        updateTyping()
        updateState()
        loadImages(flow)
        layoutCursors()
        scheduleCursor()
    }

    /// Fetches the images the note shows and are not in memory yet; each shown again once decoded.
    private func loadImages(_ flow: NoteFlow) {
        guard let loadFile else { return }
        for p in flow.paras {
            guard case .image(_, let src) = p.block, let id = NoteFiles.id(fromSrc: src),
                  NoteImages.shared.image(id) == nil, loadingImages.insert(id).inserted else { continue }
            Task { [weak self] in
                guard let data = await loadFile(id) else { return } // a failed image stays a chip until the note is opened again
                let img = await Task.detached { NoteImages.decode(data) }.value
                guard let img else { return }
                NoteImages.shared.put(id, img)
                NoteImages.shared.startReveal(id)
                self?.restyle()
                self?.redrawWhileRevealing(id)
            }
        }
    }

    /// Draws a just ticked checklist line again each frame while it pulses, and only that line.
    private func redrawWhilePulsing(_ item: [Int]) {
        Task { [weak self] in
            var done = false
            while !done {
                try? await Task.sleep(for: .milliseconds(16))
                done = NotePulse.shared.progress(item) == nil
                guard let self, let lm = self.host?.noteLayout,
                      let para = self.shown.paras.first(where: { if case .task(_, let i)? = $0.marker { return i == item }; return false }),
                      let start = lm.location(lm.documentRange.location, offsetBy: para.start),
                      let end = lm.location(start, offsetBy: max(para.length, 1)),
                      let range = NSTextRange(location: start, end: end) else { return }
                lm.invalidateLayout(for: range)
                lm.textViewportLayoutController.layoutViewport()
            }
        }
    }

    /// Lays out the image's paragraph again each frame while it is being revealed, and only that paragraph.
    private func redrawWhileRevealing(_ id: String) {
        Task { [weak self] in
            var done = false
            while !done {
                try? await Task.sleep(for: .milliseconds(16))
                done = NoteImages.shared.reveal(id) >= 1
                guard let self, let lm = self.host?.noteLayout,
                      let para = self.shown.paras.first(where: {
                          if case .image(_, let src) = $0.block { return NoteFiles.id(fromSrc: src) == id }
                          return false
                      }),
                      let start = lm.location(lm.documentRange.location, offsetBy: para.start),
                      let end = lm.location(start, offsetBy: max(para.length, 1)),
                      let range = NSTextRange(location: start, end: end) else { return }
                lm.invalidateLayout(for: range)
                lm.textViewportLayoutController.layoutViewport()
            }
        }
    }

    // MARK: - Carets of the others, and ours for them

    func layoutCursors() {
        guard let tv = host, let document else { return }
        let flow = shown
        let at: [(NoteCursor, Int)] = document.session.edit { doc in
            remoteCursors.compactMap { c in NoteCursors.resolve(doc, flow, c.head).map { (c, $0) } }
        }
        tv.noteShowCursors(at.filter { $0.1 <= tv.noteStorage.length })
    }

    private func scheduleCursor() {
        cursorTask?.cancel()
        cursorTask = Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(150))
            guard !Task.isCancelled else { return }
            self?.sendCursor()
        }
    }

    private func sendCursor() {
        guard let tv = host, let document else { return }
        guard tv.noteFocused else { document.session.setCursor(anchor: nil, head: nil); return }
        guard tv.noteStorage.string == shown.text else { return } // typing not applied yet: the next change sends it
        let sel = tv.noteSelection
        let flow = shown
        let (a, h) = document.session.edit { doc in
            (NoteCursors.sticky(doc, flow, offset: sel.location), NoteCursors.sticky(doc, flow, offset: sel.location + sel.length))
        }
        document.session.setCursor(anchor: a, head: h)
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
        guard let tv = host else { return }
        let now = tv.noteStorage.string
        guard now != shown.text else { return }
        let old = Array(shown.text.utf16), new = Array(now.utf16)
        let d = Self.diff(old, new, caret: tv.noteSelection.location)
        let inserted = String(utf16CodeUnits: Array(new[d.start..<(d.start + d.inserted)]), count: d.inserted)
        let m = pendingMarks
        pendingMarks = nil
        let caret = edits { $0.replace(d.start, d.removed, with: inserted, marks: m) } ?? nil
        let flow = currentFlow()
        show(flow, select: flow.text == now ? nil : caret.flatMap { flow.offset(of: $0) } ?? d.start)
    }

    private func updateTyping() {
        guard let tv = host, let (i, o) = shown.locate(tv.noteSelection.location) else { return }
        let p = shown.paras[i]
        let r = renderer(tv)
        tv.noteTyping = r.attributes(r.paragraphAttributes(p, first: i == shown.paras.firstIndex(where: \.isText)),
                                     pendingMarks ?? (p.block == .code ? [:] : p.marks(at: o)))
    }

    /// Where Bold, a style and the other commands apply: the live selection, or the remembered one while the Format panel is up.
    private var target: NSRange {
        guard let tv = host else { return NSRange(location: 0, length: 0) }
        guard let r = formatRange, !tv.noteFocused else { return tv.noteSelection }
        let len = tv.noteStorage.length, at = min(r.location, len)
        return NSRange(location: at, length: min(r.length, len - at))
    }

    /// Shows the remembered selection while the Format panel is up, without touching the text.
    private func highlightFormatRange() {
        guard let tv = host, let m = tv.noteLayout, let cm = m.textContentManager else { return }
        m.removeRenderingAttribute(.backgroundColor, for: m.documentRange)
        guard formatRange != nil else { return }
        let r = target
        guard r.length > 0, let a = cm.location(cm.documentRange.location, offsetBy: r.location),
              let b = cm.location(a, offsetBy: r.length), let tr = NSTextRange(location: a, end: b) else { return }
        m.addRenderingAttribute(.backgroundColor, value: PColor.noteAccent.withAlphaComponent(0.25), for: tr)
    }

    private func updateState() {
        guard host != nil else { return }
        let sel = target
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
        guard editable, host != nil else { return }
        let sel = target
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
        guard editable, host != nil else { return }
        let sel = target
        _ = edits { $0.setStyle(s, sel.location, sel.length) }
        show(currentFlow(), select: nil, keepSelection: true)
    }

    /// The Format panel: on iOS a sheet takes the keyboard away, so the selection is remembered and shown; the Mac's
    /// popover leaves the text view as it is.
    func openFormat(keepFocus: Bool = false) {
        if let tv = host, !keepFocus {
            let sel = tv.noteSelection
            refocus = tv.noteFocused
            formatRange = sel
            tv.noteUnfocus()
            highlightFormatRange()
            updateState()
        }
        showFormat = true
    }

    /// The attach or mention button: remembers the caret, then the screen shows its picker.
    func beginInsert(_ r: NoteInsertRequest) {
        guard editable, let tv = host else { return }
        insertAt = tv.noteSelection
        refocus = tv.noteFocused
        tv.noteUnfocus()
        request = r
    }

    /// A link to a note or a mention at the remembered caret.
    func insertAtom(_ tag: String, _ attrs: [String: JSONValue]) {
        guard editable else { return }
        let caret = edits { $0.insertAtom(tag, attrs, at: insertAt.location, replacing: insertAt.length) } ?? nil
        let flow = currentFlow()
        let at = caret.flatMap { flow.offset(of: $0) }
        show(flow, select: at)
        if let at { insertAt = NSRange(location: at, length: 0) }
    }

    /// An uploaded file as an image or an attachment block at the remembered caret; several go one after another.
    func insertFile(_ f: NoteFile) {
        guard editable else { return }
        let attrs: [String: JSONValue] = f.isImage
            ? ["src": .string(NoteFiles.src(f.id)), "alt": .string(f.name)]
            : ["id": .string(f.id), "name": .string(f.name), "size": .number(Double(f.size))]
        let caret = edits { $0.insertBlock(f.isImage ? "image" : "attachment", attrs, at: insertAt.location) } ?? nil
        let flow = currentFlow()
        let at = caret.flatMap { flow.offset(of: $0) }
        show(flow, select: at)
        if let at { insertAt = NSRange(location: at, length: 0) }
    }

    /// Files dropped or pasted at the caret: they go where the caret is now.
    func prepareInsertAtCaret() {
        guard let tv = host else { return }
        insertAt = tv.noteSelection
    }

    /// The text of the line at the remembered caret (task from text), trimmed; empty where it cannot become a task.
    var lineForTask: String {
        guard let (i, _) = shown.locate(insertAt.location) else { return "" }
        let p = shown.paras[i]
        guard p.isText, p.block != .code, !p.parts.contains(where: { $0.atom?.tag == "taskRef" }) else { return "" }
        return p.text.replacingOccurrences(of: NoteFlow.lineBreak, with: " ").trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Task from text: the line at the remembered caret becomes a reference to the new task.
    func insertTaskRef(taskId: String, title: String) {
        guard editable else { return }
        let attrs: [String: JSONValue] = ["taskId": .string(taskId), "title": .string(title)]
        let caret = edits { $0.replaceLine(at: insertAt.location, expected: title, with: "taskRef", attrs) } ?? nil
        let flow = currentFlow()
        let at = caret.flatMap { flow.offset(of: $0) }
        show(flow, select: at)
        if let at { insertAt = NSRange(location: at, length: 0) }
    }

    func formatClosed() {
        // the keyboard comes back with the selection the panel worked on
        if formatRange != nil { insertAt = target }
        formatRange = nil
        highlightFormatRange()
        sheetClosed()
    }

    /// A sheet over the editor went away: the keyboard comes back if it was up.
    func sheetClosed() {
        guard refocus else { return }
        refocus = false
        // the sheet is still going away: the keyboard comes back once it is gone, the caret where the insert left it
        Task { [weak self] in
            try? await Task.sleep(for: .milliseconds(350))
            guard let self, let tv = self.host else { return }
            tv.noteFocus()
            if NSMaxRange(self.insertAt) <= tv.noteStorage.length, tv.noteSelection != self.insertAt { tv.noteSelection = self.insertAt }
        }
    }

    func endEditing() { host?.noteUnfocus() }

    // MARK: - Events of the text view

    /// Before the view changes its text: typing inside one paragraph is let in (and applied after), the rest is done
    /// on the document and shown again.
    func shouldChange(_ range: NSRange, _ text: String) -> Bool {
        guard editable, !applying, let tv = host else { return false }
        if tv.noteComposing { return true }
        if remoteWaiting { remoteWaiting = false; refresh() }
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

    func didChange() {
        guard !applying, let tv = host, !tv.noteComposing else { return }
        reconcile()
        if remoteWaiting { remoteWaiting = false; refresh() }
    }

    func didChangeSelection() {
        guard !applying else { return }
        pendingMarks = nil
        updateTyping()
        updateState()
        scheduleCursor()
    }

    func didBeginEditing() { editing = true; scheduleCursor() }
    func didEndEditing() { editing = false; scheduleCursor() }

    /// A click or tap: a checkbox ticks its task, a link opens its note, an image or a file opens. True when handled.
    func click(at point: CGPoint) -> Bool {
        if let (item, checked) = taskMarker(at: point) {
            _ = edits { $0.setChecked(item: item, checked) }
            show(currentFlow(), select: nil)
            if checked, NotePulse.shared.start(item) { redrawWhilePulsing(item) }
            return true
        }
        switch hit(at: point) {
        case .note(let id)?: openNote?(id); return true
        case .block(let p)?: openBlock?(p); return true
        case nil: return false
        }
    }

    /// Whether a click at the point is the editor's (a checkbox, a link, a block), not the text view's.
    func handlesClick(at point: CGPoint) -> Bool { taskMarker(at: point) != nil || hit(at: point) != nil }

    enum Hit { case note(String), block(NotePara) }

    /// A link to a note, or an image or file block, under the point.
    private func hit(at point: CGPoint) -> Hit? {
        guard let tv = host, let lm = tv.noteLayout else { return nil }
        let origin = tv.noteTextOrigin
        let p = CGPoint(x: point.x - origin.x, y: point.y - origin.y)
        if let f = lm.textLayoutFragment(for: p) as? NoteLayoutFragment, let leaf = f.info?.leaf {
            switch leaf {
            case .rule, .table: return nil
            default:
                let o = lm.offset(from: lm.documentRange.location, to: f.rangeInElement.location)
                guard let (i, _) = shown.locate(o), !shown.paras[i].isText else { return nil }
                return .block(shown.paras[i])
            }
        }
        guard let o = tv.noteOffset(at: point) else { return nil }
        let storage = tv.noteStorage
        for at in [o, o - 1] where at >= 0 && at < storage.length {
            guard storage.attribute(.noteAtom, at: at, effectiveRange: nil) as? String == "noteLink",
                  let (i, po) = shown.locate(at) else { continue }
            let para = shown.paras[i]
            guard let part = para.parts.first(where: { $0.atom != nil && $0.start <= po && po < $0.end }), let id = part.atom?.str("noteId"),
                  let rect = tv.noteRect(for: NSRange(location: para.start + part.start, length: part.end - part.start)),
                  rect.insetBy(dx: -4, dy: -4).contains(point) else { continue }
            return .note(id)
        }
        return nil
    }

    /// The checkbox of a task under the point: the item and its new state.
    private func taskMarker(at point: CGPoint) -> ([Int], Bool)? {
        guard editable, let tv = host, let lm = tv.noteLayout else { return nil }
        let origin = tv.noteTextOrigin
        let p = CGPoint(x: point.x - origin.x, y: point.y - origin.y)
        guard let f = lm.textLayoutFragment(for: p) as? NoteLayoutFragment, let info = f.info,
              case .task(let checked, let item)? = info.marker else { return nil }
        let x = p.x // markers sit at a distance from the container's edge
        let y = p.y - f.layoutFragmentFrame.minY
        let line = f.textLineFragments.first?.typographicBounds.height ?? f.layoutFragmentFrame.height
        guard x >= info.markerX - 14, x <= info.markerX + NoteTextRenderer.listIndent, y <= line + 8 else { return nil }
        return (item, !checked)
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

/// What the attach and mention buttons ask for.
enum NoteInsertRequest: String, Identifiable {
    case photo, file, noteLink, mention, task
    var id: String { rawValue }
}
