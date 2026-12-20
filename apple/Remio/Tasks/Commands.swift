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
    /// The selected task's priority (0 to 3) and flag, for the Task menu (MacMenu).
    var priority: Int?
    var setPriority: ((Int) -> Void)?
    var flagged = false
    var toggleFlag: (() -> Void)?
    /// The list on screen, for Task › Share List….
    var shareList: (() -> Void)?
    /// Where the window is, for opening it in a new window (Mac).
    var place: Destination?
    var inspectorShown = false
    var toggleInspector: (() -> Void)?
}

extension FocusedValues {
    @Entry var remioActions: RemioActions?
    /// Puts the caret in the search field of the note list (the notes module publishes no RemioActions).
    @Entry var notesSearch: (() -> Void)?
    /// New Note of the notes list on screen: File › New makes a note there instead of a task (Mac, iPad keyboard).
    @Entry var newNote: (() -> Void)?
    /// Search Everywhere on iPad (⌘K); the Mac has it in MacCommands.
    @Entry var searchEverywhere: (() -> Void)?
}

struct RemioCommands: Commands {
    @FocusedValue(\.remioActions) private var actions
    @FocusedValue(\.notesSearch) private var notesSearch
    @FocusedValue(\.newNote) private var newNote
    @FocusedValue(\.searchEverywhere) private var searchEverywhere
    @FocusedValue(\.calActions) private var cal

    var body: some Commands {
        CommandGroup(replacing: .newItem) {
            if let cal {
                Button("New Event") { cal.newEvent?() }
                    .keyboardShortcut("n")
                    .disabled(cal.newEvent == nil)
            } else if actions == nil, let newNote {
                Button("New Note") { newNote() }
                    .keyboardShortcut("n")
            } else {
                Button("New Task") { actions?.newTask?() }
                    .keyboardShortcut("n")
                    .disabled(actions?.newTask == nil)
            }
            Button("New List") { actions?.newList() }
                .keyboardShortcut("n", modifiers: [.command, .shift])
                .disabled(actions == nil)
        }
        CommandGroup(before: .sidebar) {
            #if os(iOS)
            Button("Search Everywhere") { searchEverywhere?() }
                .keyboardShortcut("k")
                .disabled(searchEverywhere == nil)
            Divider()
            #endif
            if let cal {
                // Day, Week, Month and Agenda as in Apple Calendar (D-094)
                ForEach(Array([CalTab.day, .week, .month, .agenda].enumerated()), id: \.element) { i, tab in
                    Toggle(isOn: Binding(get: { cal.tab == tab }, set: { _ in cal.show(tab) })) { Text(tab.title) }
                        .keyboardShortcut(KeyEquivalent(Character(String(i + 1))))
                }
            } else {
                ForEach(Array(Smart.allCases.enumerated()), id: \.element) { i, smart in
                    Button { actions?.show(smart) } label: { Text(smart.title) }
                        .keyboardShortcut(KeyEquivalent(Character(String(i + 1))))
                        .disabled(actions == nil)
                }
            }
            Divider()
            Button("Sync Now") { actions?.sync() }
                .keyboardShortcut("r")
                .disabled(actions == nil)
            Divider()
        }
        // Find is in Edit, after the text commands (MacMenu)
        CommandGroup(after: .textEditing) {
            Divider()
            Button("Find") { if let actions { actions.search() } else { notesSearch?() } }
                .keyboardShortcut("f")
                .disabled(actions == nil && notesSearch == nil)
        }
        CommandMenu("Calendar") {
            Button("Go to Today") { cal?.today() }
                .keyboardShortcut("t")
                .disabled(cal == nil)
            Button("Previous") { cal?.step(-1) }
                .keyboardShortcut(.leftArrow)
                .disabled(cal == nil)
            Button("Next") { cal?.step(1) }
                .keyboardShortcut(.rightArrow)
                .disabled(cal == nil)
            Divider()
            Button("Import a .ics File…") { cal?.importIcs() }
                .keyboardShortcut("i", modifiers: [.command, .shift])
                .disabled(cal == nil)
        }
        CommandMenu("Task") {
            Button(actions?.selectedIsDone == true ? "Mark as Not Completed" : "Complete Task") { actions?.toggleDone?() }
                .keyboardShortcut(.return, modifiers: .command)
                .disabled(actions?.toggleDone == nil)
            Button("Move Up") { actions?.moveUp?() }
                .keyboardShortcut(.upArrow, modifiers: [.command, .option])
                .disabled(actions?.moveUp == nil)
            Button("Move Down") { actions?.moveDown?() }
                .keyboardShortcut(.downArrow, modifiers: [.command, .option])
                .disabled(actions?.moveDown == nil)
            Divider()
            Picker("Priority", selection: Binding { actions?.priority ?? 0 } set: { actions?.setPriority?($0) }) {
                Text("None").tag(0)
                Text("Low").tag(1)
                Text("Medium").tag(2)
                Text("High").tag(3)
            }
            .disabled(actions?.setPriority == nil)
            Button(actions?.flagged == true ? "Unflag" : "Flag") { actions?.toggleFlag?() }
                .keyboardShortcut("f", modifiers: [.command, .shift])
                .disabled(actions?.toggleFlag == nil)
            Divider()
            Button("Share List…") { actions?.shareList?() }
                .disabled(actions?.shareList == nil)
            Divider()
            Button("Delete") { actions?.delete?() }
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
