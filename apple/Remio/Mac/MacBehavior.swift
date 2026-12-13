#if os(macOS)
import AppKit
import Carbon.HIToolbox
import ServiceManagement
import SwiftUI

/// Mac-only preferences (D-082), stored on this Mac in UserDefaults.
enum MacPrefs {
    static let closeBehavior = "mac.closeBehavior"
    static let menuBarIcon = "mac.menuBarIcon"
    static let menuBarCount = "mac.menuBarCount"
    static let hotKey = "mac.hotKey"
    static let alarmWindow = "mac.alarmWindow"
    static let alarmSound = "mac.alarmSound"
    static let quickEntryList = "mac.quickEntryList"
    static let askedLogin = "mac.askedLaunchAtLogin"
}

/// What closing the last window does (Settings › General). The default keeps remio in the Dock, as Reminders does.
enum CloseBehavior: String, CaseIterable, Identifiable {
    case dock, menuBar, quit
    var id: String { rawValue }

    static var current: CloseBehavior {
        CloseBehavior(rawValue: UserDefaults.standard.string(forKey: MacPrefs.closeBehavior) ?? "") ?? .dock
    }
}

/// Keeps the Dock icon in step with the close behaviour: in "menu bar only" mode remio leaves the Dock when its last
/// window closes and comes back with the next window.
@MainActor
enum DockPolicy {
    static func update() {
        let windows = NSApp.windows.contains { $0.isVisible && $0.canBecomeMain && !($0 is NSPanel) && $0.className != "NSStatusBarWindow" }
        let accessory = CloseBehavior.current == .menuBar && !windows
        let policy: NSApplication.ActivationPolicy = accessory ? .accessory : .regular
        if NSApp.activationPolicy() != policy { NSApp.setActivationPolicy(policy) }
    }
}

/// Launch at login (Settings › General, off by default), through the system's login items.
@MainActor
enum LaunchAtLogin {
    static var isOn: Bool { SMAppService.mainApp.status == .enabled }

    static func set(_ on: Bool) {
        do {
            if on { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() }
        } catch {
            // Refused (for instance a copy not in Applications): the switch shows the real state on its next read.
        }
    }
}

/// A shortcut that works from any app (quick entry, off by default). Carbon hot keys need no Accessibility permission
/// and work in the sandbox.
struct HotKey: Codable, Equatable {
    var keyCode: UInt32
    var modifiers: UInt32   // Carbon: cmdKey, optionKey, controlKey, shiftKey
    var key: String         // what the key prints, for the label

    var label: String {
        var s = ""
        if modifiers & UInt32(controlKey) != 0 { s += "⌃" }
        if modifiers & UInt32(optionKey) != 0 { s += "⌥" }
        if modifiers & UInt32(shiftKey) != 0 { s += "⇧" }
        if modifiers & UInt32(cmdKey) != 0 { s += "⌘" }
        return s + (keyCode == UInt32(kVK_Space) ? String(localized: "Space") : key.uppercased())
    }

    /// From a key press in the recorder; nil without ⌘, ⌥ or ⌃ (a plain key would steal typing everywhere).
    init?(event: NSEvent) {
        let f = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
        var m: UInt32 = 0
        if f.contains(.command) { m |= UInt32(cmdKey) }
        if f.contains(.option) { m |= UInt32(optionKey) }
        if f.contains(.control) { m |= UInt32(controlKey) }
        if f.contains(.shift) { m |= UInt32(shiftKey) }
        guard m & UInt32(cmdKey | optionKey | controlKey) != 0 else { return nil }
        keyCode = UInt32(event.keyCode)
        modifiers = m
        key = event.charactersIgnoringModifiers ?? ""
    }

    static var saved: HotKey? {
        get { UserDefaults.standard.data(forKey: MacPrefs.hotKey).flatMap { try? JSONDecoder().decode(HotKey.self, from: $0) } }
        set {
            UserDefaults.standard.set(newValue.flatMap { try? JSONEncoder().encode($0) }, forKey: MacPrefs.hotKey)
            GlobalHotKey.shared.install(newValue)
        }
    }
}

/// Registers the saved shortcut with the system and opens quick entry when it is pressed.
@MainActor
final class GlobalHotKey {
    static let shared = GlobalHotKey()
    private var ref: EventHotKeyRef?
    private var handler: EventHandlerRef?

    func install(_ key: HotKey?) {
        if let ref { UnregisterEventHotKey(ref); self.ref = nil }
        guard let key else { return }
        if handler == nil {
            var spec = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))
            InstallEventHandler(GetApplicationEventTarget(), { _, _, _ in
                DispatchQueue.main.async { QuickEntry.shared.show() }
                return noErr
            }, 1, &spec, nil, &handler)
        }
        let id = EventHotKeyID(signature: OSType(0x726D696F), id: 1) // "rmio"
        RegisterEventHotKey(key.keyCode, key.modifiers, id, GetApplicationEventTarget(), 0, &ref)
    }
}

/// The shortcut field in Settings: click, press the keys; the ✕ clears it.
struct HotKeyRecorder: View {
    @State private var key = HotKey.saved
    @State private var recording = false
    @State private var monitor: Any?

    var body: some View {
        HStack(spacing: 6) {
            Button {
                recording ? stop() : start()
            } label: {
                Text(recording ? String(localized: "Press keys…") : key?.label ?? String(localized: "Record Shortcut"))
                    .monospacedDigit().frame(minWidth: 120)
            }
            if key != nil && !recording {
                Button { key = nil; HotKey.saved = nil } label: { Image(systemName: "xmark.circle.fill") }
                    .buttonStyle(.borderless).foregroundStyle(.secondary)
                    .accessibilityLabel(Text("Remove Shortcut"))
            }
        }
        .onDisappear(perform: stop)
    }

    private func start() {
        recording = true
        GlobalHotKey.shared.install(nil) // so pressing the old shortcut records it instead of opening quick entry
        monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { e in
            if e.keyCode == UInt16(kVK_Escape) { stop(); return nil }
            if let k = HotKey(event: e) { key = k; HotKey.saved = k; stop() }
            return nil
        }
    }

    private func stop() {
        if let monitor { NSEvent.removeMonitor(monitor) }
        monitor = nil
        if recording { recording = false; GlobalHotKey.shared.install(key) }
    }
}
#endif
