#if os(macOS)
import AppKit
import RemioCore
import SwiftUI

/// Search Everywhere on the Mac, ⌘K (MacHledaniVse): the shared view (`SearchEverywhereView`) in a borderless panel over
/// the app's window. Esc, a click outside, ⌘K again or opening a result closes it.
@MainActor
final class SearchEverywhere {
    static let shared = SearchEverywhere()
    var model: AppModel?
    private var panel: NSPanel?
    /// The window under the panel, brought back when a result opens there.
    private weak var window: NSWindow?
    private var openWindow: OpenWindowAction?
    private var resign: NSObjectProtocol?
    /// Bumped on every show: the view clears its query and plays its entrance.
    private let session = SearchSession()

    func show(openWindow: OpenWindowAction) {
        guard let model else { return }
        if let panel, panel.isVisible { close(); return } // ⌘K again closes it
        self.openWindow = openWindow
        window = NSApp.keyWindow ?? NSApp.mainWindow
        let panel = panel ?? make(model)
        self.panel = panel
        let size = panel.frame.size
        if let frame = window?.frame {
            panel.setFrameOrigin(NSPoint(x: frame.midX - size.width / 2, y: frame.maxY - 64 - size.height))
        } else {
            panel.center()
        }
        panel.alphaValue = 0
        panel.makeKeyAndOrderFront(nil)
        session.count += 1 // after the panel is key, so the field can take the keyboard
        NSAnimationContext.runAnimationGroup { c in
            c.duration = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion ? 0.1 : 0.15
            panel.animator().alphaValue = 1
        }
    }

    func close() {
        panel?.orderOut(nil)
    }

    /// Brings the window under the panel back and closes the panel, before a result is shown there.
    func returnToWindow() {
        close()
        (window ?? NSApp.windows.first { $0.isVisible && !($0 is NSPanel) })?.makeKeyAndOrderFront(nil)
    }

    func inNewWindow(_ open: (OpenWindowAction) -> Void) {
        close()
        if let openWindow { open(openWindow) }
    }

    private func make(_ model: AppModel) -> NSPanel {
        let p = SearchPanel(contentRect: NSRect(x: 0, y: 0, width: 780, height: 560),
                         styleMask: [.borderless], backing: .buffered, defer: false)
        p.session = session
        p.isMovableByWindowBackground = true
        p.level = .floating
        p.hidesOnDeactivate = true
        p.isReleasedWhenClosed = false
        p.isOpaque = false
        p.backgroundColor = .clear
        p.hasShadow = true
        let host = SearchHost(
            close: { SearchEverywhere.shared.close() },
            returnToWindow: { SearchEverywhere.shared.returnToWindow() },
            newWindow: { target in
                SearchEverywhere.shared.inNewWindow { open in
                    switch target {
                    case .note(let id): open(id: "note", value: id)
                    case .list(let id): open(value: WindowPlace(destination: .list(id)))
                    }
                }
            },
            quickEntry: { SearchEverywhere.shared.close(); QuickEntry.shared.show() })
        p.contentView = NSHostingView(rootView: SearchEverywhereView(session: session, host: host).environment(model))
        resign = NotificationCenter.default.addObserver(forName: NSWindow.didResignKeyNotification, object: p, queue: .main) { _ in
            MainActor.assumeIsolated { SearchEverywhere.shared.close() } // a click outside closes it
        }
        return p
    }
}
/// The search panel takes its keys before the text field (arrows) and the menu bar (⌘1 to ⌘3, ⌘Return), which
/// would otherwise act on the window under it.
final class SearchPanel: NSPanel {
    var session: SearchSession?
    override var canBecomeKey: Bool { true }
    override func cancelOperation(_ sender: Any?) { SearchEverywhere.shared.close() }

    private var monitor: Any?

    // A local monitor sees a key before the menu bar does (it would take ⌘1 to ⌘3 and ⌘Return for the window
    // under the panel) and before the field editor (arrows).
    override func becomeKey() {
        super.becomeKey()
        guard monitor == nil else { return }
        monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [weak self] event in
            guard let self, event.window === self, let key = self.searchKey(event), self.session?.key?(key) == true else { return event }
            return nil
        }
    }

    override func resignKey() {
        super.resignKey()
        if let monitor { NSEvent.removeMonitor(monitor) }
        monitor = nil
    }

    private func searchKey(_ event: NSEvent) -> SearchKey? {
        let mods = event.modifierFlags.intersection([.command, .option, .control, .shift])
        switch (event.keyCode, mods) {
        case (125, []): return .down
        case (126, []): return .up
        case (36, .command), (76, .command): return .openNew
        default: break
        }
        // key codes, not characters: on a Czech or French keyboard the number row types letters
        if mods == .command, let n = [18: 0, 19: 1, 20: 2][Int(event.keyCode)] { return .scope(n) }
        return nil
    }
}
#endif
