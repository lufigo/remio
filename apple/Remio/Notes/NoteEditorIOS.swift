#if os(iOS)
import RemioCore
import SwiftUI
import UIKit

/// The iOS host of the note editor (D-076, D-082): a `UITextView` with TextKit 2, the bar over the keyboard, taps on
/// checkboxes and links, and the "Aa" sheet. The logic is in `NoteEditorController` (`NoteEditor.swift`).
extension NoteEditorController {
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
        host = tv
        updateAccessory()
        return tv
    }

    /// The bar over the keyboard is for narrow windows; a wide iPad window has the tools in its toolbar, and a bar
    /// there would stretch over every column when a hardware keyboard is attached.
    var textView: NoteTextView? { host as? NoteTextView }

    func updateAccessory() {
        guard let tv = textView else { return }
        let narrow = tv.traitCollection.horizontalSizeClass != .regular
        guard narrow != (tv.inputAccessoryView != nil) else { return }
        tv.inputAccessoryView = narrow ? accessory() : nil
        if tv.isFirstResponder { tv.reloadInputViews() }
    }

    /// Attaches the property pills, which sit under the title.
    func attachPills(_ view: UIView) {
        textView?.pills = view
        textView?.addSubview(view)
    }

    @objc func tapped(_ g: UITapGestureRecognizer) {
        _ = click(at: g.location(in: textView))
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
        shouldChange(range, text)
    }

    func textViewDidChange(_ tv: UITextView) { didChange() }

    func textView(_ tv: UITextView, editMenuForTextIn range: NSRange, suggestedActions: [UIMenuElement]) -> UIMenu? {
        guard editable else { return nil }
        let task = UIAction(title: String(localized: "Make Task"), image: UIImage(systemName: "checklist.checked")) { [weak self] _ in
            self?.beginInsert(.task)
        }
        return UIMenu(children: suggestedActions + [task])
    }

    func textViewDidChangeSelection(_ tv: UITextView) { didChangeSelection() }
    func textViewDidBeginEditing(_ tv: UITextView) { didBeginEditing() }
    func textViewDidEndEditing(_ tv: UITextView) { didEndEditing() }
}

extension NoteEditorController: UIGestureRecognizerDelegate {
    func gestureRecognizerShouldBegin(_ g: UIGestureRecognizer) -> Bool { handlesClick(at: g.location(in: textView)) }

    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { false }

    /// While editing, the text view's own taps would move the caret first: they wait, and this one fails at once
    /// anywhere but on a checkbox.
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
        other.view === textView && other is UITapGestureRecognizer
    }
}

/// The editor's text view: the date above the text, a placeholder for an empty note, the width of a page on iPad,
/// and the iPad shortcuts for marks routed to the document.
final class NoteTextView: UITextView, NoteTextHost {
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

    // MARK: NoteTextHost

    var noteStorage: NSTextStorage { textStorage }
    var noteSelection: NSRange {
        get { selectedRange }
        set { selectedRange = newValue }
    }
    var noteComposing: Bool { markedTextRange != nil }
    var noteTyping: [NSAttributedString.Key: Any] {
        get { typingAttributes }
        set { typingAttributes = newValue }
    }
    var noteFocused: Bool { isFirstResponder }
    var noteEditable: Bool {
        get { isEditable }
        set { isEditable = newValue }
    }
    var noteHeader: String? {
        get { header.text }
        set { header.text = newValue }
    }
    var notePlaceholderHidden: Bool {
        get { placeholder.isHidden }
        set { placeholder.isHidden = newValue }
    }
    var noteLayout: NSTextLayoutManager? { textLayoutManager }
    var noteTextOrigin: CGPoint { CGPoint(x: textContainerInset.left, y: textContainerInset.top) }
    var noteUndo: UndoManager? { undoManager }
    func noteFocus() { becomeFirstResponder() }
    func noteUnfocus() { resignFirstResponder() }

    func noteRenderer(titleGap: CGFloat) -> NoteTextRenderer {
        let w = textContainer.size.width > 0 ? textContainer.size.width : bounds.width - textContainerInset.left - textContainerInset.right
        return NoteTextRenderer(traits: traitCollection, width: max(w, 100), titleGap: titleGap)
    }

    func noteShowCursors(_ list: [(NoteCursor, Int)]) { showCursors(list) }

    func noteOffset(at point: CGPoint) -> Int? {
        closestPosition(to: point).map { offset(from: beginningOfDocument, to: $0) }
    }

    func noteRect(for range: NSRange) -> CGRect? {
        guard let start = position(from: beginningOfDocument, offset: range.location),
              let end = position(from: start, offset: range.length),
              let r = textRange(from: start, to: end) else { return nil }
        return firstRect(for: r)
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
            .titleMode(.inline)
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
                .background(on ? Color.accentColor.opacity(0.18) : Color.tertiaryFill, in: RoundedRectangle(cornerRadius: 10))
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

#endif
