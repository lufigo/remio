#if os(iOS) // notes on the Mac come with an editor of their own (APPLE.md, Mac)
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
    @ObservationIgnored weak var textView: NoteTextView?
    @ObservationIgnored private var shown = NoteFlow([XNode]())
    @ObservationIgnored private var seenVersion = -1
    @ObservationIgnored private var pendingMarks: [String: JSONValue]?
    @ObservationIgnored private var applying = false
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
        textView = tv
        updateAccessory()
        return tv
    }

    /// The bar over the keyboard is for narrow windows; a wide iPad window has the tools in its toolbar, and a bar
    /// there would stretch over every column when a hardware keyboard is attached.
    func updateAccessory() {
        guard let tv = textView else { return }
        let narrow = tv.traitCollection.horizontalSizeClass != .regular
        guard narrow != (tv.inputAccessoryView != nil) else { return }
        tv.inputAccessoryView = narrow ? accessory() : nil
        if tv.isFirstResponder { tv.reloadInputViews() }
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
        if document.sync.cursors != remoteCursors {
            remoteCursors = document.sync.cursors
            layoutCursors()
        }
        if focusWhenShown, editable {
            focusWhenShown = false
            Task { @MainActor [weak tv] in tv?.becomeFirstResponder() }
        }
    }

    /// Attaches the property pills, which sit under the title.
    func attachPills(_ view: UIView) {
        textView?.pills = view
        textView?.addSubview(view)
    }

    private func renderer(_ tv: UITextView) -> NoteTextRenderer {
        let w = tv.textContainer.size.width > 0 ? tv.textContainer.size.width : tv.bounds.width - tv.textContainerInset.left - tv.textContainerInset.right
        return NoteTextRenderer(traits: tv.traitCollection, width: max(w, 100), titleGap: titleGap)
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
        let rendered = renderer(tv).render(flow)
        let trailing = flow.paras.last.flatMap { $0.length == 0 ? renderer(tv).paragraphAttributes($0, first: flow.paras.count == 1)[.notePara] as? NoteParaInfo : nil }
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
                self?.restyle()
            }
        }
    }

    // MARK: - Carets of the others, and ours for them

    func layoutCursors() {
        guard let tv = textView, let document else { return }
        let flow = shown
        let at: [(NoteCursor, Int)] = document.session.edit { doc in
            remoteCursors.compactMap { c in NoteCursors.resolve(doc, flow, c.head).map { (c, $0) } }
        }
        tv.showCursors(at.filter { $0.1 <= tv.textStorage.length })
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
        guard let tv = textView, let document else { return }
        guard tv.isFirstResponder else { document.session.setCursor(anchor: nil, head: nil); return }
        guard tv.textStorage.string == shown.text else { return } // typing not applied yet: the next change sends it
        let sel = tv.selectedRange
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
        let r = renderer(tv)
        tv.typingAttributes = r.attributes(r.paragraphAttributes(p, first: i == shown.paras.firstIndex(where: \.isText)),
                                           pendingMarks ?? (p.block == .code ? [:] : p.marks(at: o)))
    }

    /// Where Bold, a style and the other commands apply: the live selection, or the remembered one while the Format panel is up.
    private var target: NSRange {
        guard let tv = textView else { return NSRange(location: 0, length: 0) }
        guard let r = formatRange, !tv.isFirstResponder else { return tv.selectedRange }
        let len = tv.textStorage.length, at = min(r.location, len)
        return NSRange(location: at, length: min(r.length, len - at))
    }

    /// Shows the remembered selection while the Format panel is up, without touching the text.
    private func highlightFormatRange() {
        guard let tv = textView, let m = tv.textLayoutManager, let cm = m.textContentManager else { return }
        m.removeRenderingAttribute(.backgroundColor, for: m.documentRange)
        guard formatRange != nil else { return }
        let r = target
        guard r.length > 0, let a = cm.location(cm.documentRange.location, offsetBy: r.location),
              let b = cm.location(a, offsetBy: r.length), let tr = NSTextRange(location: a, end: b) else { return }
        m.addRenderingAttribute(.backgroundColor, value: tv.tintColor.withAlphaComponent(0.25), for: tr)
    }

    private func updateState() {
        guard textView != nil else { return }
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
        guard editable, textView != nil else { return }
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
        guard editable, textView != nil else { return }
        let sel = target
        _ = edits { $0.setStyle(s, sel.location, sel.length) }
        show(currentFlow(), select: nil, keepSelection: true)
    }

    func openFormat() {
        if let tv = textView {
            let sel = tv.selectedRange
            refocus = tv.isFirstResponder
            formatRange = sel
            tv.resignFirstResponder()
            highlightFormatRange()
            updateState()
        }
        showFormat = true
    }

    /// The attach or mention button: remembers the caret, then the screen shows its picker.
    func beginInsert(_ r: NoteInsertRequest) {
        guard editable, let tv = textView else { return }
        insertAt = tv.selectedRange
        refocus = tv.isFirstResponder
        tv.resignFirstResponder()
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
            guard let self, let tv = self.textView else { return }
            tv.becomeFirstResponder()
            if NSMaxRange(self.insertAt) <= tv.textStorage.length, tv.selectedRange != self.insertAt { tv.selectedRange = self.insertAt }
        }
    }

    func endEditing() { textView?.resignFirstResponder() }

    @objc private func tapped(_ g: UITapGestureRecognizer) {
        let point = g.location(in: textView)
        if let (item, checked) = taskMarker(at: point) {
            _ = edits { $0.setChecked(item: item, checked) }
            show(currentFlow(), select: nil)
            return
        }
        switch hit(at: point) {
        case .note(let id)?: openNote?(id)
        case .block(let p)?: openBlock?(p)
        case nil: break
        }
    }

    enum Hit { case note(String), block(NotePara) }

    /// A link to a note, or an image or file block, under the point.
    private func hit(at point: CGPoint) -> Hit? {
        guard let tv = textView, let lm = tv.textLayoutManager else { return nil }
        let p = CGPoint(x: point.x - tv.textContainerInset.left, y: point.y - tv.textContainerInset.top)
        if let f = lm.textLayoutFragment(for: p) as? NoteLayoutFragment, let leaf = f.info?.leaf {
            switch leaf {
            case .rule, .table: return nil
            default:
                let o = lm.offset(from: lm.documentRange.location, to: f.rangeInElement.location)
                guard let (i, _) = shown.locate(o), !shown.paras[i].isText else { return nil }
                return .block(shown.paras[i])
            }
        }
        guard let pos = tv.closestPosition(to: point) else { return nil }
        let o = tv.offset(from: tv.beginningOfDocument, to: pos)
        for at in [o, o - 1] where at >= 0 && at < tv.textStorage.length {
            guard tv.textStorage.attribute(.noteAtom, at: at, effectiveRange: nil) as? String == "noteLink",
                  let (i, po) = shown.locate(at) else { continue }
            let para = shown.paras[i]
            guard let part = para.parts.first(where: { $0.atom != nil && $0.start <= po && po < $0.end }), let id = part.atom?.str("noteId"),
                  let start = tv.position(from: tv.beginningOfDocument, offset: para.start + part.start),
                  let end = tv.position(from: start, offset: part.end - part.start),
                  let range = tv.textRange(from: start, to: end),
                  tv.firstRect(for: range).insetBy(dx: -4, dy: -4).contains(point) else { continue }
            return .note(id)
        }
        return nil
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
        // a long press offers to make the line a task
        let check = UIBarButtonItem(image: UIImage(systemName: "checklist"), primaryAction: UIAction { [weak self] _ in self?.setStyle(.checklist) },
                                    menu: UIMenu(children: [
                                        UIAction(title: String(localized: "Make Task"), image: UIImage(systemName: "checklist.checked")) { [weak self] _ in self?.beginInsert(.task) },
                                    ]))
        check.accessibilityLabel = String(localized: "Checklist")
        let attach = UIBarButtonItem(image: UIImage(systemName: "paperclip"), menu: UIMenu(children: [
            UIAction(title: String(localized: "Photo Library"), image: UIImage(systemName: "photo.on.rectangle")) { [weak self] _ in self?.beginInsert(.photo) },
            UIAction(title: String(localized: "Choose File"), image: UIImage(systemName: "folder")) { [weak self] _ in self?.beginInsert(.file) },
            UIAction(title: String(localized: "Link to Note"), image: UIImage(systemName: "link")) { [weak self] _ in self?.beginInsert(.noteLink) },
        ]))
        attach.accessibilityLabel = String(localized: "Attachment")
        let mention = UIBarButtonItem(image: UIImage(systemName: "at"), primaryAction: UIAction { [weak self] _ in self?.beginInsert(.mention) })
        mention.accessibilityLabel = String(localized: "Mention")
        let hide = UIBarButtonItem(image: UIImage(systemName: "keyboard.chevron.compact.down"), primaryAction: UIAction { [weak self] _ in self?.endEditing() })
        hide.accessibilityLabel = String(localized: "Hide Keyboard")
        bar.items = [aa, .flexibleSpace(), check, .flexibleSpace(), attach, .flexibleSpace(), mention, .flexibleSpace(), hide]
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

    func textView(_ tv: UITextView, editMenuForTextIn range: NSRange, suggestedActions: [UIMenuElement]) -> UIMenu? {
        guard editable else { return nil }
        let task = UIAction(title: String(localized: "Make Task"), image: UIImage(systemName: "checklist.checked")) { [weak self] _ in
            self?.beginInsert(.task)
        }
        return UIMenu(children: suggestedActions + [task])
    }

    func textViewDidChangeSelection(_ tv: UITextView) {
        guard !applying else { return }
        pendingMarks = nil
        updateTyping()
        updateState()
        scheduleCursor()
    }

    func textViewDidBeginEditing(_ tv: UITextView) { editing = true; scheduleCursor() }
    func textViewDidEndEditing(_ tv: UITextView) { editing = false; scheduleCursor() }
}

extension NoteEditorController: UIGestureRecognizerDelegate {
    func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool {
        let p = g.location(in: textView)
        return taskMarker(at: p) != nil || hit(at: p) != nil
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
    /// The property pills, under the title.
    var pills: UIView?
    private var carets: [Int: RemoteCaretView] = [:]
    private var lastWidth: CGFloat = 0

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
            v.controller?.updateAccessory()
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
        if let pills, let lm = textLayoutManager, let f = lm.textLayoutFragment(for: lm.documentRange.location) {
            let w = bounds.width - 2 * side
            let h = pills.sizeThatFits(CGSize(width: w, height: 200)).height
            let lineEnd = f.textLineFragments.last.map { $0.typographicBounds.maxY } ?? f.layoutFragmentFrame.height
            pills.frame = CGRect(x: side, y: inset.top + f.layoutFragmentFrame.minY + lineEnd + 6, width: w, height: h)
            pills.isHidden = (controller?.titleGap ?? 0) == 0
        }
        // images are sized to the width of the text
        if abs(bounds.width - lastWidth) > 1 {
            let first = lastWidth == 0
            lastWidth = bounds.width
            if !first { controller?.restyle() }
        }
        controller?.layoutCursors()
    }

    /// Others' carets: a bar in their colour with their name above it.
    func showCursors(_ list: [(NoteCursor, Int)]) {
        var keep = Set<Int>()
        for (c, offset) in list {
            guard let pos = position(from: beginningOfDocument, offset: offset) else { continue }
            let rect = caretRect(for: pos)
            guard !rect.isNull, !rect.isInfinite else { continue }
            keep.insert(c.client)
            let v = carets[c.client] ?? {
                let v = RemoteCaretView()
                addSubview(v)
                carets[c.client] = v
                return v
            }()
            v.set(name: c.name, color: UIColor(hex: c.color) ?? .systemBlue)
            v.place(at: rect)
        }
        for (id, v) in carets where !keep.contains(id) {
            v.removeFromSuperview()
            carets[id] = nil
        }
    }

    // ⌘B, ⌘I, ⌘U from a hardware keyboard and the edit menu change the document, never the view's attributes
    override func toggleBoldface(_ sender: Any?) { controller?.toggle(.bold) }
    override func toggleItalics(_ sender: Any?) { controller?.toggle(.italic) }
    override func toggleUnderline(_ sender: Any?) { controller?.toggle(.underline) }

    // The system sends these keys only when the view edits attributes itself, which this one must not.
    override var keyCommands: [UIKeyCommand]? {
        guard isEditable else { return super.keyCommands }
        let marks: [(String, Selector, String)] = [
            ("b", #selector(toggleBoldface(_:)), String(localized: "Bold")),
            ("i", #selector(toggleItalics(_:)), String(localized: "Italic")),
            ("u", #selector(toggleUnderline(_:)), String(localized: "Underline")),
        ]
        return (super.keyCommands ?? []) + marks.map { key, action, title in
            let c = UIKeyCommand(title: title, action: action, input: key, modifierFlags: .command)
            c.wantsPriorityOverSystemBehavior = true
            return c
        }
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        controller?.updateAccessory()
    }

    override func canPerformAction(_ action: Selector, withSender sender: Any?) -> Bool {
        // without a selection the mark applies to what is typed next
        if [#selector(toggleBoldface(_:)), #selector(toggleItalics(_:)), #selector(toggleUnderline(_:))].contains(action) {
            return isEditable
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
    var pills: NotePropertyPills?

    final class Coordinator { var host: UIHostingController<NotePropertyPills>? }

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> NoteTextView {
        let v = controller.makeView()
        if let pills {
            let host = UIHostingController(rootView: pills)
            host.view.backgroundColor = .clear
            host.sizingOptions = .intrinsicContentSize
            controller.attachPills(host.view)
            context.coordinator.host = host
        }
        return v
    }

    func updateUIView(_ v: NoteTextView, context: Context) {
        if let pills { context.coordinator.host?.rootView = pills }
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

/// What the attach and mention buttons ask for.
enum NoteInsertRequest: String, Identifiable {
    case photo, file, noteLink, mention, task
    var id: String { rawValue }
}

/// Someone else's caret in the text (the web's look: a bar and a name tag in their colour).
final class RemoteCaretView: UIView {
    private let bar = UIView()
    private let label = UILabel()

    override init(frame: CGRect) {
        super.init(frame: frame)
        isUserInteractionEnabled = false
        label.font = .systemFont(ofSize: 11, weight: .semibold)
        label.textColor = .white
        label.layer.cornerRadius = 4
        label.layer.maskedCorners = [.layerMinXMinYCorner, .layerMaxXMinYCorner, .layerMaxXMaxYCorner]
        label.clipsToBounds = true
        label.textAlignment = .center
        addSubview(bar)
        addSubview(label)
        isAccessibilityElement = false
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    func set(name: String, color: UIColor) {
        label.text = name
        label.backgroundColor = color
        bar.backgroundColor = color
    }

    func place(at caret: CGRect) {
        let size = label.intrinsicContentSize
        let tagFrame = CGRect(x: 0, y: 0, width: size.width + 10, height: size.height + 2)
        frame = CGRect(x: caret.minX - 1, y: caret.minY - tagFrame.height, width: max(tagFrame.width, 2), height: caret.height + tagFrame.height)
        label.frame = tagFrame
        bar.frame = CGRect(x: 0, y: tagFrame.height, width: 2, height: caret.height)
    }
}

extension UIColor {
    /// `#rrggbb`, nil for anything else.
    convenience init?(hex: String) {
        guard hex.count == 7, hex.hasPrefix("#"), let v = Int(hex.dropFirst(), radix: 16) else { return nil }
        self.init(red: CGFloat((v >> 16) & 0xff) / 255, green: CGFloat((v >> 8) & 0xff) / 255, blue: CGFloat(v & 0xff) / 255, alpha: 1)
    }
}
#endif
