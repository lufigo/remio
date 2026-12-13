#if os(macOS)
import AppKit
import RemioCore
import SwiftUI

/// Quick entry from anywhere (MacRychle): a floating panel over the current app with one line understood like the
/// smart entry ("Zavolat zubaři zítra 9:00 !"), the list to put it in, Return adds, Esc closes.
@MainActor
final class QuickEntry {
    static let shared = QuickEntry()
    var model: AppModel?
    private var panel: NSPanel?

    func show() {
        guard let model else { return }
        let panel = panel ?? make(model)
        self.panel = panel
        panel.center()
        panel.setFrameOrigin(NSPoint(x: panel.frame.minX, y: panel.frame.minY + (panel.screen?.frame.height ?? 800) / 6))
        NSApp.activate()
        panel.makeKeyAndOrderFront(nil)
    }

    func close() { panel?.orderOut(nil) }

    private func make(_ model: AppModel) -> NSPanel {
        let p = KeyPanel(contentRect: NSRect(x: 0, y: 0, width: 620, height: 120),
                         styleMask: [.titled, .fullSizeContentView, .nonactivatingPanel], backing: .buffered, defer: false)
        p.titleVisibility = .hidden
        p.titlebarAppearsTransparent = true
        p.isMovableByWindowBackground = true
        p.level = .floating
        p.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        p.hidesOnDeactivate = false
        p.isReleasedWhenClosed = false
        for b in [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton] { p.standardWindowButton(b)?.isHidden = true }
        p.contentView = NSHostingView(rootView: QuickEntryView { [weak self] in self?.close() }.environment(model))
        return p
    }
}

/// A panel that takes the keyboard although it does not activate its app's windows.
final class KeyPanel: NSPanel {
    override var canBecomeKey: Bool { true }
    override func cancelOperation(_ sender: Any?) { orderOut(nil) }
}

struct QuickEntryView: View {
    @Environment(AppModel.self) private var model
    let close: () -> Void
    @State private var line = ""
    @AppStorage(MacPrefs.quickEntryList) private var listId = ""
    @FocusState private var focused: Bool

    private var target: String? {
        model.library.list(listId)?.id ?? model.library.lists.first?.id
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                Image(systemName: "plus.circle.fill").font(.title2).foregroundStyle(Color.accentColor)
                TextField("New task — try “Call the dentist tomorrow 9:00 !”", text: $line)
                    .textFieldStyle(.plain).font(.title3)
                    .focused($focused)
                    .onSubmit(add)
            }
            HStack {
                Picker(selection: Binding { target ?? "" } set: { listId = $0 }) {
                    ForEach(model.library.lists) { l in Text(verbatim: l.name).tag(l.id) }
                } label: { Text("List") }
                .fixedSize()
                Spacer()
                Text("Return adds · Esc closes").font(.caption).foregroundStyle(.secondary)
            }
        }
        .padding(.horizontal, 18).padding(.vertical, 14)
        .frame(width: 620)
        .onAppear { focused = true }
        .onReceive(NotificationCenter.default.publisher(for: NSWindow.didBecomeKeyNotification)) { _ in focused = true }
    }

    private func add() {
        let text = line.trimmingCharacters(in: .whitespaces)
        guard !text.isEmpty, let target else { return }
        _ = model.addSmartTask(text, to: target)
        line = ""
        close()
    }
}
#endif
