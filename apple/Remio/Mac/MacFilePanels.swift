#if os(macOS)
import AppKit
import UniformTypeIdentifiers

/// Save and open panels for exports and imports of notes (the Mac has no share sheet for files to save).
@MainActor
enum MacFilePanels {
    /// Asks where to save a file made in a temporary folder and copies it there.
    static func save(_ file: URL) {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = file.lastPathComponent
        panel.canCreateDirectories = true
        guard panel.runModal() == .OK, let target = panel.url else { return }
        try? FileManager.default.removeItem(at: target)
        try? FileManager.default.copyItem(at: file, to: target)
    }

    /// One file of the given types, nil when cancelled.
    static func open(_ types: [UTType]) -> URL? {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = types
        panel.allowsMultipleSelection = false
        panel.canChooseDirectories = false
        return panel.runModal() == .OK ? panel.url : nil
    }
}
#endif
