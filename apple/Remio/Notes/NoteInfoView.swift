import RemioCore
import SwiftUI

/// "Information" of a note (IphoneVlastnosti on iPhone as a sheet, IpadPoznamkyInfo on iPad as a side panel):
/// its properties with an editor each, what it links to, what links to it, and who made it.
struct NoteInfoView: View {
    let extras: NoteExtras
    let store: NotesStore
    let editable: Bool
    let openNote: (String) -> Void
    /// On iPad the information is an inspector panel: its navigation bar joins the note's toolbar (even while the
    /// panel is closed, and hiding it hides the note's too), so the panel leaves it empty and shows its title and Close
    /// in the list instead.
    var panel = false
    var close: () -> Void = {}
    @Environment(\.dismiss) private var dismiss
    @State private var newProperty = false
    @State private var showHistory = false

    var body: some View {
        NavigationStack {
            List {
                if panel {
                    HStack {
                        Text("Information").font(.title3.bold())
                        Spacer()
                        Button(action: close) { Label("Close", systemImage: "xmark.circle.fill") }
                            .labelStyle(.iconOnly).font(.title2).foregroundStyle(.secondary).buttonStyle(.plain)
                    }
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 8, leading: 4, bottom: 0, trailing: 4))
                }
                Section("Properties") {
                    ForEach(extras.shown) { d in
                        PropertyRow(def: d, value: extras.values[d.id], extras: extras, store: store, editable: editable)
                            .swipeActions {
                                if editable { Button("Remove", systemImage: "minus.circle", role: .destructive) { extras.remove(d.id) } }
                            }
                    }
                    if extras.shown.isEmpty && !editable {
                        Text("No properties").foregroundStyle(.secondary)
                    }
                    if editable {
                        Menu {
                            ForEach(extras.unused) { d in
                                Button { extras.add(d) } label: { Label(d.name, systemImage: Self.symbol(d.type)) }
                            }
                            if extras.collectionId != nil {
                                if !extras.unused.isEmpty { Divider() }
                                Button { newProperty = true } label: { Label("New Property…", systemImage: "plus") }
                            }
                        } label: {
                            Label("Add Property", systemImage: "plus")
                        }
                        .disabled(extras.unused.isEmpty && extras.collectionId == nil)
                    }
                }
                if !extras.refs.notes.isEmpty || !extras.refs.tasks.isEmpty {
                    Section("Links") {
                        ForEach(extras.refs.notes, id: \.id) { r in
                            Button { open(r.id) } label: { Label(displayTitle(r.title), systemImage: "doc.text") }
                        }
                        ForEach(extras.refs.tasks, id: \.id) { r in
                            let state = extras.taskStates[r.id]
                            Label {
                                Text(verbatim: r.title).strikethrough(state?.done == true).foregroundStyle(state?.deleted == true ? .secondary : .primary)
                            } icon: {
                                Image(systemName: state?.done == true ? "checkmark.circle.fill" : "circle")
                            }
                            .accessibilityValue(Text(state?.done == true ? "Task completed" : "Task not completed"))
                        }
                    }
                }
                if let backlinks = extras.info?.backlinks, !backlinks.isEmpty {
                    Section("Backlinks") {
                        ForEach(backlinks) { b in
                            Button { open(b.id) } label: { Label(displayTitle(b.title), systemImage: "doc.text") }
                        }
                    }
                }
                NoteCommentsSection(social: extras.social)
                if extras.social.canEdit {
                    Section("History") {
                        let versions = LabeledContent("Versions") {
                            if let n = extras.social.versions?.count { Text(n, format: .number) }
                        }
                        if panel {
                            // a link in the panel would push onto the note's column, so the history gets its own sheet
                            Button { showHistory = true } label: {
                                HStack(spacing: 10) {
                                    versions
                                    Image(systemName: "chevron.right").font(.footnote.bold()).foregroundStyle(.tertiary)
                                }
                            }
                            .tint(.primary)
                        } else {
                            NavigationLink { NoteHistoryView(social: extras.social) } label: { versions }
                        }
                    }
                    .task { await extras.social.loadVersions() }
                }
                if let info = extras.info {
                    Section {
                        if !info.createdBy.isEmpty { LabeledContent("Created by", value: info.createdBy) }
                        if let d = NoteDates.parse(info.createdAt) { LabeledContent("Created", value: d.formatted(date: .abbreviated, time: .shortened)) }
                        if let d = NoteDates.parse(info.updatedAt) { LabeledContent("Modified", value: d.formatted(date: .abbreviated, time: .shortened)) }
                        LabeledContent("Words", value: info.words.formatted())
                    }
                }
            }
            .scrollDismissesKeyboard(.interactively)
            .navigationTitle(panel ? Text(verbatim: "") : Text("Information"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if !panel {
                    ToolbarItem(placement: .confirmationAction) {
                        Button { dismiss() } label: { Label("Close", systemImage: "xmark") }
                    }
                }
            }
            .overlay { if extras.info == nil { ProgressView() } }
            .sheet(isPresented: $newProperty) { NewPropertySheet(extras: extras) }
            .sheet(isPresented: $showHistory) {
                NavigationStack {
                    NoteHistoryView(social: extras.social)
                        .toolbar {
                            ToolbarItem(placement: .cancellationAction) {
                                Button { showHistory = false } label: { Label("Close", systemImage: "xmark") }
                            }
                        }
                }
            }
            .alert(Text(extras.social.problem ?? ""), isPresented: Binding(get: { extras.social.problem != nil }, set: { if !$0 { extras.social.problem = nil } })) {
                Button("OK", role: .cancel) {}
            }
        }
    }

    private func open(_ id: String) {
        dismiss()
        openNote(id)
    }

    static func symbol(_ type: String) -> String {
        switch type {
        case "number": "number"
        case "date": "calendar"
        case "checkbox": "checkmark.square"
        case "select": "chevron.down.circle"
        case "multi": "tag"
        case "url": "link"
        case "user": "person"
        case "note": "doc.text"
        default: "textformat"
        }
    }

    static func typeName(_ type: String) -> LocalizedStringResource {
        switch type {
        case "number": "Number"
        case "date": "Date"
        case "checkbox": "Checkbox"
        case "select": "Select"
        case "multi": "Multi-select"
        case "url": "Link"
        case "user": "Person"
        case "note": "Note"
        default: "Text"
        }
    }
}

/// One property with the editor of its type.
private struct PropertyRow: View {
    let def: PropDef
    let value: JSONValue?
    let extras: NoteExtras
    let store: NotesStore
    let editable: Bool

    var body: some View {
        LabeledContent {
            editor.disabled(!editable)
        } label: {
            Label(def.name, systemImage: NoteInfoView.symbol(def.type))
        }
    }

    @ViewBuilder private var editor: some View {
        switch def.type {
        case "checkbox":
            Toggle(isOn: Binding(get: { NoteProps.checked(value) }, set: { extras.set(def.id, .bool($0)) })) { Text(verbatim: def.name) }
                .labelsHidden()
        case "number":
            CommitField(initial: NoteProps.number(value).map { $0.formatted(.number.grouping(.never)) } ?? "", keyboard: .decimalPad) { s in
                let n = Double(s.replacingOccurrences(of: ",", with: ".").trimmingCharacters(in: .whitespaces))
                extras.set(def.id, n.map(JSONValue.number))
            }
        case "url":
            HStack {
                CommitField(initial: NoteProps.text(value), keyboard: .URL) { extras.set(def.id, .string($0.trimmingCharacters(in: .whitespaces))) }
                if let u = URL(string: NoteProps.text(value)), ["http", "https"].contains(u.scheme?.lowercased() ?? "") {
                    Link(destination: u) { Image(systemName: "arrow.up.right.square") }.accessibilityLabel(Text("Open Link"))
                }
            }
        case "date":
            let day = NoteExtras.day(NoteProps.text(value))
            HStack {
                DatePicker("", selection: Binding(get: { day ?? .now }, set: { extras.set(def.id, .string(NoteExtras.dayString($0))) }), displayedComponents: .date)
                    .labelsHidden()
                    .opacity(day == nil ? 0.4 : 1)
                if day != nil, editable {
                    Button { extras.set(def.id, nil) } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary) }
                        .buttonStyle(.plain).accessibilityLabel(Text("Clear"))
                }
            }
        case "select":
            Menu {
                Button("None") { extras.set(def.id, nil) }
                ForEach(def.options, id: \.name) { o in
                    Button { extras.set(def.id, .string(o.name)) } label: {
                        if NoteProps.text(value) == o.name { Label(o.name, systemImage: "checkmark") } else { Text(verbatim: o.name) }
                    }
                }
            } label: { menuLabel(extras.display(def, value)) }
        case "multi":
            let chosen = NoteProps.multi(value)
            Menu {
                ForEach(def.options, id: \.name) { o in
                    Button {
                        let next = chosen.contains(o.name) ? chosen.filter { $0 != o.name } : chosen + [o.name]
                        extras.set(def.id, .array(next.map(JSONValue.string)))
                    } label: {
                        if chosen.contains(o.name) { Label(o.name, systemImage: "checkmark") } else { Text(verbatim: o.name) }
                    }
                }
            } label: { menuLabel(extras.display(def, value)) }
        case "user":
            Menu {
                Button("None") { extras.set(def.id, nil) }
                ForEach(extras.people) { p in
                    Button { extras.set(def.id, .string(p.userId)) } label: { Text(verbatim: p.displayName) }
                }
            } label: { menuLabel(extras.display(def, value)) }
        case "note":
            Menu {
                Button("None") { extras.set(def.id, nil) }
                ForEach(notes, id: \.id) { n in
                    Button { extras.set(def.id, .string(n.id)) } label: { Text(verbatim: displayTitle(n.title)) }
                }
            } label: { menuLabel(extras.display(def, value)) }
        default:
            CommitField(initial: NoteProps.text(value), keyboard: .default) { extras.set(def.id, .string($0)) }
        }
    }

    private var notes: [NoteListItem] {
        guard let tree = store.tree, let c = extras.collectionId else { return [] }
        return tree.notes(in: .collection(c)).filter { $0.id != extras.noteId }
    }

    private func menuLabel(_ text: String?) -> some View {
        Text(verbatim: text ?? String(localized: "Empty")).foregroundStyle(text == nil ? .secondary : .primary).lineLimit(1)
    }
}

/// A text field that writes its value when the user is done with it (Return or leaving the field), not per letter.
private struct CommitField: View {
    let initial: String
    let keyboard: UIKeyboardType
    let commit: (String) -> Void
    @State private var text = ""
    @FocusState private var focused: Bool

    var body: some View {
        TextField("Empty", text: $text)
            .multilineTextAlignment(.trailing)
            .keyboardType(keyboard)
            .textInputAutocapitalization(keyboard == .default ? .sentences : .never)
            .focused($focused)
            .onAppear { text = initial }
            .onChange(of: initial) { if !focused { text = initial } }
            .onChange(of: focused) { if !focused, text != initial { commit(text) } }
            .onSubmit { if text != initial { commit(text) } }
    }
}

/// A new property of the collection: its name and type (the rest is set on the web, D-063).
private struct NewPropertySheet: View {
    let extras: NoteExtras
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var type = "text"
    @State private var saving = false

    var body: some View {
        NavigationStack {
            Form {
                TextField("Property Name", text: $name)
                Picker("Type", selection: $type) {
                    ForEach(["text", "number", "date", "checkbox", "url", "user", "note"], id: \.self) { t in
                        Label { Text(NoteInfoView.typeName(t)) } icon: { Image(systemName: NoteInfoView.symbol(t)) }.tag(t)
                    }
                }
                Section {} footer: { Text("Choices for select properties are set up in the web app.") }
            }
            .navigationTitle("New Property")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add") {
                        saving = true
                        Task {
                            await extras.create(name: name, type: type)
                            dismiss()
                        }
                    }
                    .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty || saving)
                }
            }
        }
        .presentationDetents([.medium])
    }
}

/// The pills under the title (IphoneVlastnosti): the first values, "+n" for the rest, a tap opens the information.
struct NotePropertyPills: View {
    let extras: NoteExtras
    let open: () -> Void

    var body: some View {
        let pills = extras.pills
        Button(action: open) {
            HStack(spacing: 6) {
                ForEach(Array(pills.prefix(3).enumerated()), id: \.offset) { i, p in
                    Text(verbatim: p.text)
                        .font(.footnote.weight(.medium))
                        .lineLimit(1)
                        .padding(.horizontal, 10).padding(.vertical, 4)
                        .foregroundStyle(i == 0 ? Color.accentColor : Color.primary)
                        .background(i == 0 ? Color.accentColor.opacity(0.14) : Color(.tertiarySystemFill), in: Capsule())
                }
                if pills.count > 3 {
                    Text(verbatim: "+\(pills.count - 3)").font(.footnote.weight(.medium))
                        .padding(.horizontal, 10).padding(.vertical, 4)
                        .background(Color(.tertiarySystemFill), in: Capsule())
                }
                Image(systemName: "chevron.down").font(.footnote).foregroundStyle(.secondary)
                Spacer(minLength: 0)
            }
            .frame(minHeight: 32)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text("Properties"))
        .accessibilityValue(Text(verbatim: pills.map { "\($0.def.name): \($0.text)" }.joined(separator: ", ")))
        .accessibilityHint(Text("Opens the note's information"))
    }
}

/// Picks a note to link to (PoznamkyVlozitOdkaz): every note of the tree but this one, searchable.
struct NoteLinkPicker: View {
    let store: NotesStore
    let exclude: String
    let pick: (String, String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""

    var body: some View {
        NavigationStack {
            List(items, id: \.id) { n in
                Button {
                    pick(n.id, n.title)
                    dismiss()
                } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(verbatim: displayTitle(n.title)).foregroundStyle(.primary)
                        if let loc = n.location { Text(verbatim: loc).font(.caption).foregroundStyle(.secondary) }
                    }
                }
                .tint(.primary)
            }
            .overlay { if items.isEmpty { ContentUnavailableView.search(text: query) } }
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always))
            .navigationTitle("Link to Note")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
        }
    }

    private var items: [NoteListItem] {
        guard let tree = store.tree else { return [] }
        var seen = Set<String>()
        let all = (tree.collections.flatMap { tree.notes(in: .collection($0.id)) } + tree.notes(in: .shared))
            .filter { $0.id != exclude && seen.insert($0.id).inserted }
        let q = query.trimmingCharacters(in: .whitespaces)
        return q.isEmpty ? all : all.filter { displayTitle($0.title).localizedStandardContains(q) }
    }
}

/// Picks someone to mention (PoznamkyVlozitZminka): the members of the collection.
struct MentionPicker: View {
    let people: [NotePerson]
    let pick: (NotePerson) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var query = ""

    var body: some View {
        NavigationStack {
            List(items) { p in
                Button {
                    pick(p)
                    dismiss()
                } label: {
                    HStack(spacing: 10) {
                        PeerAvatar(name: p.displayName, color: NotePalette.color(for: p.userId))
                        Text(verbatim: p.displayName).foregroundStyle(.primary)
                    }
                }
                .tint(.primary)
            }
            .overlay {
                if items.isEmpty {
                    if query.isEmpty { ContentUnavailableView("Nobody to mention", systemImage: "at", description: Text("Share the collection to mention people.")) }
                    else { ContentUnavailableView.search(text: query) }
                }
            }
            .searchable(text: $query, placement: .navigationBarDrawer(displayMode: .always))
            .navigationTitle("Mention")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
    }

    private var items: [NotePerson] {
        let q = query.trimmingCharacters(in: .whitespaces)
        return q.isEmpty ? people : people.filter { $0.displayName.localizedStandardContains(q) }
    }
}

/// An initial on a circle in the person's colour.
struct PeerAvatar: View {
    let name: String
    let color: String
    var size: CGFloat = 28

    var body: some View {
        Text(verbatim: String(name.first.map(String.init) ?? "?").uppercased())
            .font(.system(size: size * 0.46, weight: .semibold))
            .foregroundStyle(.white)
            .frame(width: size, height: size)
            .background(Color(hex: color), in: Circle())
            .accessibilityHidden(true)
    }
}

/// Who else has the note open right now: overlapping avatars.
struct NotePeersView: View {
    let peers: [NotePeer]

    var body: some View {
        HStack(spacing: -8) {
            ForEach(peers.prefix(4), id: \.name) { p in
                PeerAvatar(name: p.name, color: p.color, size: 26).overlay(Circle().stroke(Color(.systemBackground), lineWidth: 2))
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("Also editing: \(peers.map(\.name).formatted(.list(type: .and)))"))
    }
}
