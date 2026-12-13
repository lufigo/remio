import RemioCore
import SwiftUI
import UniformTypeIdentifiers

/// What the menu bar and the iPad keyboard shortcuts act on (D-071), published by the signed-in window.
/// A nil action greys its menu item out.
struct RemioActions {
    var newTask: (() -> Void)?
    var newList: () -> Void
    var search: () -> Void
    var sync: () -> Void
    var show: (Smart) -> Void
    var toggleDone: (() -> Void)?
    var selectedIsDone = false
    var delete: (() -> Void)?
    var moveUp: (() -> Void)?
    var moveDown: (() -> Void)?
    /// Where the window is, for opening it in a new window (Mac).
    var place: Destination?
    var inspectorShown = false
    var toggleInspector: (() -> Void)?
}

extension FocusedValues {
    @Entry var remioActions: RemioActions?
    /// Puts the caret in the search field of the note list (the notes module publishes no RemioActions).
    @Entry var notesSearch: (() -> Void)?
}

struct RemioCommands: Commands {
    @FocusedValue(\.remioActions) private var actions
    @FocusedValue(\.notesSearch) private var notesSearch

    var body: some Commands {
        CommandGroup(replacing: .newItem) {
            Button("New Task") { actions?.newTask?() }
                .keyboardShortcut("n")
                .disabled(actions?.newTask == nil)
            Button("New List") { actions?.newList() }
                .keyboardShortcut("n", modifiers: [.command, .shift])
                .disabled(actions == nil)
        }
        CommandGroup(before: .sidebar) {
            ForEach(Array(Smart.allCases.enumerated()), id: \.element) { i, smart in
                Button { actions?.show(smart) } label: { Text(smart.title) }
                    .keyboardShortcut(KeyEquivalent(Character(String(i + 1))))
                    .disabled(actions == nil)
            }
            Divider()
            Button("Search") { if let actions { actions.search() } else { notesSearch?() } }
                .keyboardShortcut("f")
                .disabled(actions == nil && notesSearch == nil)
            Button("Sync Now") { actions?.sync() }
                .keyboardShortcut("r")
                .disabled(actions == nil)
            Divider()
        }
        CommandMenu("Task") {
            Button(actions?.selectedIsDone == true ? "Mark as Not Completed" : "Mark as Completed") { actions?.toggleDone?() }
                .keyboardShortcut(.return, modifiers: .command)
                .disabled(actions?.toggleDone == nil)
            Button("Move Up") { actions?.moveUp?() }
                .keyboardShortcut(.upArrow, modifiers: [.command, .option])
                .disabled(actions?.moveUp == nil)
            Button("Move Down") { actions?.moveDown?() }
                .keyboardShortcut(.downArrow, modifiers: [.command, .option])
                .disabled(actions?.moveDown == nil)
            Divider()
            Button("Delete Task") { actions?.delete?() }
                .keyboardShortcut(.delete, modifiers: .command)
                .disabled(actions?.delete == nil)
        }
    }
}

/// Files and pictures dropped on a task become its attachments (iPad drag & drop from Files, Photos or another app).
enum AttachmentDrop {
    static let types: [UTType] = [.item]

    @MainActor
    static func accept(_ providers: [NSItemProvider], model: AppModel, task: TaskItem) -> Bool {
        var any = false
        for p in providers {
            // Plain text and links are not files; everything else that is data is.
            guard let id = p.registeredTypeIdentifiers.first(where: { t in
                guard let u = UTType(t) else { return false }
                return u.conforms(to: .data) && !u.conforms(to: .text) && !u.conforms(to: .url)
            }) else { continue }
            let type = UTType(id)
            let base = p.suggestedName ?? "file-\(Int(Date().timeIntervalSince1970))"
            any = true
            _ = p.loadFileRepresentation(forTypeIdentifier: id) { url, _ in
                guard let url, let data = try? Data(contentsOf: url) else { return }
                let ext = url.pathExtension.isEmpty ? (type?.preferredFilenameExtension ?? "") : url.pathExtension
                let name = ext.isEmpty || base.hasSuffix("." + ext) ? base : "\(base).\(ext)"
                let mime = type?.preferredMIMEType ?? "application/octet-stream"
                Task { @MainActor in model.attach(data, filename: name, mime: mime, to: task) }
            }
        }
        return any
    }
}
