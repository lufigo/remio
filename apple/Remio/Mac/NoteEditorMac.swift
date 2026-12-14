#if os(macOS)
import AppKit
import RemioCore
import SwiftUI

/// The Mac host of the note editor (D-082): an `NSTextView` with TextKit 2 in a scroll view, a page at most 760 points
/// wide. Typing, Enter, styles and marks go through the shared `NoteEditorController` exactly as on iOS; this view only
/// forwards events, draws the date above the text, the placeholder, the property pills and the others' carets.
final class MacNoteTextView: NSTextView, NoteTextHost {
    weak var controller: NoteEditorController?
    private let header = PassThroughLabel(labelWithString: "")
    private let placeholder = PassThroughLabel(labelWithString: "")
    /// The property pills, under the title.
    var pills: NSView?
    private var carets: [Int: MacRemoteCaretView] = [:]
    private var lastWidth: CGFloat = 0

    static func make(controller: NoteEditorController) -> MacNoteTextView {
        let tv = MacNoteTextView(usingTextLayoutManager: true)
        tv.controller = controller
        tv.textLayoutManager?.delegate = controller
        tv.delegate = controller
        tv.textContainer?.lineFragmentPadding = 0
        tv.textContainer?.widthTracksTextView = true
        tv.isRichText = true
        tv.importsGraphics = false
        tv.usesFontPanel = false
        tv.usesRuler = false
        tv.allowsUndo = true
        tv.isVerticallyResizable = true
        tv.isHorizontallyResizable = false
        tv.autoresizingMask = [.width]
        tv.drawsBackground = true
        tv.backgroundColor = .textBackgroundColor
        tv.isAutomaticTextCompletionEnabled = false
        tv.setUp()
        controller.host = tv
        return tv
    }

    private func setUp() {
        header.font = .preferredFont(forTextStyle: .caption1)
        header.textColor = .secondaryLabelColor
        header.alignment = .center
        addSubview(header)
        placeholder.stringValue = String(localized: "Title")
        placeholder.textColor = .placeholderTextColor
        placeholder.font = NSFont.preferredFont(forTextStyle: .title1).adding(bold: true, italic: false)
        addSubview(placeholder)
    }

    override var isFlipped: Bool { true }

    override func setFrameSize(_ newSize: NSSize) {
        super.setFrameSize(newSize)
        layoutChrome()
    }

    /// Page margins, the date, the placeholder and the pills; a new width lays images out again.
    func layoutChrome() {
        let width = bounds.width
        let side = max(40, (width - 760) / 2)
        let headerHeight: CGFloat = header.stringValue.isEmpty ? 0 : header.intrinsicContentSize.height
        let inset = NSSize(width: side, height: 0)
        if textContainerInset != inset { textContainerInset = inset }
        header.frame = CGRect(x: 0, y: 14, width: width, height: headerHeight)
        let top = 14 + headerHeight + (headerHeight > 0 ? 10 : 0)
        // the text starts under the date: the top margin is the first line's paragraph spacing
        topMargin = top
        placeholder.frame = CGRect(x: side, y: top, width: max(0, width - 2 * side), height: placeholder.intrinsicContentSize.height)
        // hidden without properties: an empty pills view would still catch clicks on the text under it
        pills?.isHidden = (controller?.titleGap ?? 0) == 0
        if let pills, !pills.isHidden, let lm = textLayoutManager, let f = lm.textLayoutFragment(for: lm.documentRange.location) {
            let w = width - 2 * side
            let h = pills.fittingSize.height
            let lineEnd = f.textLineFragments.last.map { $0.typographicBounds.maxY } ?? f.layoutFragmentFrame.height
            pills.frame = CGRect(x: side, y: textContainerOrigin.y + f.layoutFragmentFrame.minY + lineEnd + 6, width: w, height: h)
        }
        if abs(width - lastWidth) > 1 {
            let first = lastWidth == 0
            lastWidth = width
            if !first { controller?.restyle() }
        }
        controller?.layoutCursors()
    }

    /// Space above the text for the date; `textContainerOrigin` puts the text under it.
    private var topMargin: CGFloat = 14 {
        didSet { if topMargin != oldValue { invalidateTextContainerOrigin() } }
    }

    override var textContainerOrigin: NSPoint {
        NSPoint(x: textContainerInset.width, y: topMargin)
    }

    override func viewDidChangeEffectiveAppearance() {
        super.viewDidChangeEffectiveAppearance()
        controller?.restyle()
    }

    override func layout() {
        super.layout()
        layoutChrome()
    }

    // MARK: Clicks, paste, marks

    override func mouseDown(with event: NSEvent) {
        let p = convert(event.locationInWindow, from: nil)
        if event.clickCount == 1, let controller, controller.handlesClick(at: p), controller.click(at: p) { return }
        super.mouseDown(with: event)
    }

    /// Pasted text comes in as plain text: the document keeps the marks, not the view.
    override func paste(_ sender: Any?) { pasteAsPlainText(sender) }
    override var readablePasteboardTypes: [NSPasteboard.PasteboardType] { [.string] }

    // ⌘B and ⌘I from Format › Font would change the view's attributes; the document's marks change instead
    override func changeFont(_ sender: Any?) {}
    override func underline(_ sender: Any?) { controller?.toggle(.underline) }

    override func becomeFirstResponder() -> Bool {
        let ok = super.becomeFirstResponder()
        if ok { controller?.didBeginEditing() }
        return ok
    }

    override func resignFirstResponder() -> Bool {
        let ok = super.resignFirstResponder()
        if ok { controller?.didEndEditing() }
        return ok
    }

    // MARK: NoteTextHost

    var noteStorage: NSTextStorage { textStorage ?? NSTextStorage() }
    var noteSelection: NSRange {
        get { selectedRange() }
        set { setSelectedRange(newValue) }
    }
    var noteComposing: Bool { hasMarkedText() }
    var noteTyping: [NSAttributedString.Key: Any] {
        get { typingAttributes }
        set { typingAttributes = newValue }
    }
    var noteFocused: Bool { window?.firstResponder === self }
    var noteEditable: Bool {
        get { isEditable }
        set { isEditable = newValue }
    }
    var noteHeader: String? {
        get { header.stringValue.isEmpty ? nil : header.stringValue }
        set {
            guard header.stringValue != (newValue ?? "") else { return }
            header.stringValue = newValue ?? ""
            layoutChrome()
        }
    }
    var notePlaceholderHidden: Bool {
        get { placeholder.isHidden }
        set { placeholder.isHidden = newValue }
    }
    var noteLayout: NSTextLayoutManager? { textLayoutManager }
    var noteTextOrigin: CGPoint { textContainerOrigin }
    var noteUndo: UndoManager? { undoManager }
    func noteFocus() { window?.makeFirstResponder(self) }
    func noteUnfocus() { if noteFocused { window?.makeFirstResponder(nil) } }

    func noteRenderer(titleGap: CGFloat) -> NoteTextRenderer {
        let w = bounds.width - 2 * textContainerInset.width
        return NoteTextRenderer(width: max(w, 100), titleGap: titleGap)
    }

    func noteOffset(at point: CGPoint) -> Int? {
        let i = characterIndexForInsertion(at: point)
        return i == NSNotFound ? nil : i
    }

    func noteRect(for range: NSRange) -> CGRect? {
        guard let lm = textLayoutManager, let cm = lm.textContentManager,
              let a = cm.location(cm.documentRange.location, offsetBy: range.location),
              let b = cm.location(a, offsetBy: range.length), let tr = NSTextRange(location: a, end: b) else { return nil }
        var out: CGRect?
        lm.enumerateTextSegments(in: tr, type: range.length == 0 ? .selection : .standard, options: []) { _, rect, _, _ in
            out = out.map { $0.union(rect) } ?? rect
            return range.length > 0
        }
        let o = textContainerOrigin
        return out?.offsetBy(dx: o.x, dy: o.y)
    }

    /// Others' carets: a bar in their colour with their name above it.
    func noteShowCursors(_ list: [(NoteCursor, Int)]) {
        var keep = Set<Int>()
        for (c, offset) in list {
            guard var rect = noteRect(for: NSRange(location: offset, length: 0)), !rect.isNull, !rect.isInfinite else { continue }
            if rect.height < 4 { rect.size.height = NSFont.preferredFont(forTextStyle: .body).noteLineHeight }
            keep.insert(c.client)
            let v = carets[c.client] ?? {
                let v = MacRemoteCaretView()
                addSubview(v)
                carets[c.client] = v
                return v
            }()
            v.set(name: c.name, color: PColor(hex: c.color) ?? .systemBlue)
            v.place(at: rect)
        }
        for (id, v) in carets where !keep.contains(id) {
            v.removeFromSuperview()
            carets[id] = nil
        }
    }
}

extension NoteEditorController: NSTextViewDelegate {
    func textView(_ tv: NSTextView, shouldChangeTextIn range: NSRange, replacementString text: String?) -> Bool {
        // attributes alone never change from the view: the document carries the marks
        guard let text else { return false }
        return shouldChange(range, text)
    }

    func textDidChange(_ notification: Notification) { didChange() }

    func textViewDidChangeSelection(_ notification: Notification) { didChangeSelection() }

    func textView(_ view: NSTextView, menu: NSMenu, for event: NSEvent, at charIndex: Int) -> NSMenu? {
        guard editable else { return menu }
        menu.insertItem(.separator(), at: 0)
        let item = NSMenuItem(title: String(localized: "Make Task"), action: #selector(makeTaskFromMenu), keyEquivalent: "")
        item.target = self
        item.image = NSImage(systemSymbolName: "checklist.checked", accessibilityDescription: nil)
        menu.insertItem(item, at: 0)
        return menu
    }

    @objc private func makeTaskFromMenu() { beginInsert(.task) }
}

/// Someone else's caret in the text (the web's look: a bar and a name tag in their colour).
final class MacRemoteCaretView: NSView {
    private let bar = NSView()
    private let label = NSTextField(labelWithString: "")

    override init(frame: NSRect) {
        super.init(frame: frame)
        wantsLayer = true
        bar.wantsLayer = true
        label.font = .systemFont(ofSize: 10, weight: .semibold)
        label.textColor = .white
        label.alignment = .center
        label.wantsLayer = true
        label.layer?.cornerRadius = 3
        label.drawsBackground = true
        addSubview(bar)
        addSubview(label)
        setAccessibilityElement(false)
    }

    required init?(coder: NSCoder) { fatalError("not used") }

    override var isFlipped: Bool { true }
    override func hitTest(_ point: NSPoint) -> NSView? { nil }

    func set(name: String, color: NSColor) {
        label.stringValue = name
        label.backgroundColor = color
        bar.layer?.backgroundColor = color.cgColor
    }

    func place(at caret: CGRect) {
        let size = label.intrinsicContentSize
        let tag = CGRect(x: 0, y: 0, width: size.width + 8, height: size.height)
        frame = CGRect(x: caret.minX - 1, y: caret.minY - tag.height, width: max(tag.width, 2), height: caret.height + tag.height)
        label.frame = tag
        bar.frame = CGRect(x: 0, y: tag.height, width: 2, height: caret.height)
    }
}

/// SwiftUI host of the editor, the same shape as the iOS one. `version` changes with every change of the document.
struct NoteTextEditor: NSViewRepresentable {
    let controller: NoteEditorController
    let document: NoteDocument
    let version: Int
    let editable: Bool
    let header: String?
    var pills: NotePropertyPills?

    final class Coordinator { var host: NSHostingView<NotePropertyPills>? }

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeNSView(context: Context) -> NSScrollView {
        let scroll = NSScrollView()
        scroll.hasVerticalScroller = true
        scroll.drawsBackground = true
        scroll.backgroundColor = .textBackgroundColor
        scroll.automaticallyAdjustsContentInsets = true
        let tv = MacNoteTextView.make(controller: controller)
        tv.minSize = NSSize(width: 0, height: 0)
        tv.maxSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude)
        tv.textContainer?.containerSize = NSSize(width: 0, height: CGFloat.greatestFiniteMagnitude)
        scroll.documentView = tv
        if let pills {
            let host = NSHostingView(rootView: pills)
            host.sizingOptions = .intrinsicContentSize
            tv.pills = host
            tv.addSubview(host)
            context.coordinator.host = host
        }
        return scroll
    }

    func updateNSView(_ scroll: NSScrollView, context: Context) {
        if let pills { context.coordinator.host?.rootView = pills }
        controller.update(document: document, editable: editable, header: header)
        (scroll.documentView as? MacNoteTextView)?.layoutChrome()
    }
}

/// The "Aa" popover (MacPoznamkyStyly): B I U S, then the styles with their shortcuts from the Format menu; the current
/// ones are ticked and a choice applies at once.
/// A label drawn over the text (the date, the placeholder): a click on it goes to the text view under it.
final class PassThroughLabel: NSTextField {
    override func hitTest(_ point: NSPoint) -> NSView? { nil }
}

struct NoteFormatPopover: View {
    let controller: NoteEditorController

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 6) {
                mark(.bold, Text(verbatim: "B").fontWeight(.heavy), "Bold")
                mark(.italic, Text(verbatim: "I").italic(), "Italic")
                mark(.underline, Text(verbatim: "U").underline(), "Underline")
                mark(.strike, Text(verbatim: "S").strikethrough(), "Strikethrough")
            }
            Divider()
            VStack(spacing: 0) {
                ForEach(NoteStyle.menuStyles, id: \.self) { s in
                    Button { controller.setStyle(s) } label: {
                        HStack {
                            Image(systemName: "checkmark").opacity(controller.style == s ? 1 : 0).font(.caption.bold())
                            s.label
                            Spacer(minLength: 24)
                            Text(verbatim: s.shortcutText).foregroundStyle(.secondary)
                        }
                        .padding(.horizontal, 8).padding(.vertical, 4)
                        .contentShape(.rect)
                    }
                    .buttonStyle(MenuRowStyle())
                    if s == .code || s == .checklist { Divider().padding(.vertical, 3) }
                }
            }
        }
        .padding(10)
        .frame(width: 260)
        .focusEffectDisabled()
        // Escape closes the panel and the keyboard goes back to the text (a focused button would keep it)
        .background {
            Button("Close") { controller.showFormat = false; controller.formatClosed() }
                .keyboardShortcut(.cancelAction)
                .hidden()
        }
    }

    private func mark(_ m: NoteMark, _ label: Text, _ name: LocalizedStringKey) -> some View {
        let on = controller.marks.contains(m)
        return Button { controller.toggle(m) } label: {
            label.font(.title3).frame(maxWidth: .infinity, minHeight: 30)
                .background(on ? Color.accentColor.opacity(0.2) : Color.tertiaryFill.opacity(0.5), in: .rect(cornerRadius: 7))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text(name))
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}

/// A row of a popover menu: the accent fill under the pointer, as a menu has.
private struct MenuRowStyle: ButtonStyle {
    @State private var hover = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .foregroundStyle(hover ? Color.white : Color.primary)
            .background(hover ? Color.accentColor : .clear, in: .rect(cornerRadius: 5))
            .onHover { hover = $0 }
    }
}

extension NoteStyle {
    /// The styles in the Format menu and the "Aa" popover, in their order (MacPoznamkyStyly).
    static let menuStyles: [NoteStyle] = [.heading1, .heading2, .heading3, .body, .code, .bullets, .numbered, .checklist, .quote, .callout]

    @ViewBuilder var label: some View {
        switch self {
        case .heading1: Text("Heading 1").font(.title3.bold())
        case .heading2: Text("Heading 2").font(.headline)
        case .heading3: Text("Heading 3").font(.subheadline.bold())
        case .body: Text("Text")
        case .code: Text("Code").font(.body.monospaced())
        case .bullets: Text("Bulleted List")
        case .numbered: Text("Numbered List")
        case .checklist: Text("Checklist")
        case .quote: Text("Quote")
        case .callout: Text("Callout")
        }
    }

    /// The plain name, for the Format menu.
    var menuTitle: Text {
        switch self {
        case .heading1: Text("Heading 1")
        case .heading2: Text("Heading 2")
        case .heading3: Text("Heading 3")
        case .body: Text("Text")
        case .code: Text("Code")
        case .bullets: Text("Bulleted List")
        case .numbered: Text("Numbered List")
        case .checklist: Text("Checklist")
        case .quote: Text("Quote")
        case .callout: Text("Callout")
        }
    }

    /// The key of the Format menu, as in Apple Notes (Title, Heading, Subheading, Body, Monostyled, the lists and
    /// Block Quote); ⇧⌘3 would never reach the app, macOS takes it for a screenshot. Callout has no Notes key.
    var shortcutKey: KeyEquivalent {
        switch self {
        case .heading1: "t"
        case .heading2: "h"
        case .heading3: "j"
        case .body: "b"
        case .code: "m"
        case .bullets: "7"
        case .numbered: "9"
        case .checklist: "l"
        case .quote: "'"
        case .callout: "u"
        }
    }

    /// Block Quote is ⌘' in Apple Notes, every other style ⇧⌘.
    var shortcutModifiers: EventModifiers { self == .quote ? .command : [.command, .shift] }

    var shortcutText: String { (self == .quote ? "⌘" : "⇧⌘") + String(shortcutKey.character).uppercased() }
}
#endif
