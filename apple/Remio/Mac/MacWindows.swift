#if os(macOS)
import RemioCore
import SwiftUI

/// What a Mac window shows (D-082: several windows). Each window gets its own id, so File › New Window always opens
/// a new one; a list opened in a new window carries the list.
struct WindowPlace: Codable, Hashable {
    var id = UUID()
    var place: String?

    init(destination: Destination? = nil) { place = destination?.key }

    var destination: Destination? { place.flatMap(Destination.init(key:)) }
}

/// The Mac menus beyond those shared with the iPad (MacMenu): new and list windows, the inspector, the main window,
/// quick entry.
struct MacCommands: Commands {
    @FocusedValue(\.remioActions) private var actions
    @Environment(\.openWindow) private var openWindow

    var body: some Commands {
        CommandGroup(after: .newItem) {
            Divider()
            Button("New Window") { openWindow(value: WindowPlace()) }
                .keyboardShortcut("n", modifiers: [.command, .control])
            Button("Open in New Window") { openWindow(value: WindowPlace(destination: actions?.place)) }
                .keyboardShortcut("o", modifiers: [.command, .option])
                .disabled(actions?.place == nil)
            Divider()
            Button("Quick Entry…") { QuickEntry.shared.show() }
        }
        CommandGroup(after: .sidebar) {
            Button(actions?.inspectorShown == true ? "Hide Inspector" : "Show Inspector") { actions?.toggleInspector?() }
                .keyboardShortcut("i", modifiers: [.command, .option])
                .disabled(actions?.toggleInspector == nil)
        }
        CommandGroup(before: .windowList) {
            Button("Main Window") {
                if let w = NSApp.windows.first(where: { $0.isVisible && $0.canBecomeMain }) { w.makeKeyAndOrderFront(nil) } else { openWindow(value: WindowPlace()) }
            }
            .keyboardShortcut("0")
            Divider()
        }
    }
}
#endif
