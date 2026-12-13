import PhotosUI
import QuickLook
import RemioCore
import SwiftUI
import UniformTypeIdentifiers

/// Subtasks under the task (shown and deleted with it).
struct SubtasksSection: View {
    @Environment(AppModel.self) private var model
    let task: TaskItem
    @State private var newTitle = ""
    @FocusState private var adding: Bool

    var body: some View {
        let subs = (model.library.subtasks[task.id] ?? []).sorted { ($0.position, $0.id) < ($1.position, $1.id) }
        Section("Subtasks") {
            ForEach(subs) { sub in
                HStack(spacing: 10) {
                    Button { model.toggleDone(sub) } label: {
                        Image(systemName: sub.isDone ? "checkmark.circle.fill" : "circle").foregroundStyle(sub.isDone ? AnyShapeStyle(.tint) : AnyShapeStyle(.secondary))
                    }
                    .buttonStyle(.borderless)
                    .accessibilityLabel(Text(sub.isDone ? "Mark as Not Completed" : "Mark as Completed"))
                    Text(verbatim: sub.title).strikethrough(sub.isDone).foregroundStyle(sub.isDone ? .secondary : .primary)
                }
                .swipeActions { Button("Delete", systemImage: "trash", role: .destructive) { model.delete(sub) } }
            }
            HStack(spacing: 10) {
                Image(systemName: "plus.circle.fill").foregroundStyle(.tint).accessibilityHidden(true)
                TextField("Add subtask", text: $newTitle)
                    .focused($adding)
                    .submitLabel(.done)
                    .onSubmit {
                        model.addSubtask(newTitle, to: task)
                        newTitle = ""
                        adding = true
                    }
            }
        }
    }
}

/// Tags of the list as toggles, plus a field for a new one.
struct TagsSection: View {
    @Environment(AppModel.self) private var model
    let task: TaskItem
    @State private var newTag = ""

    var body: some View {
        let all = model.extras.tags[task.listId] ?? []
        let on = Set(model.extras.tags(of: task.id, in: task.listId).map(\.id))
        Section("Tags") {
            if !all.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: 8) {
                        ForEach(all) { tag in
                            Button { model.toggleTag(tag, on: task) } label: {
                                Text(verbatim: "#\(tag.name)")
                                    .padding(.horizontal, 10).padding(.vertical, 5)
                                    .background(on.contains(tag.id) ? AnyShapeStyle(.tint) : AnyShapeStyle(Color.tertiaryFill), in: .capsule)
                                    .foregroundStyle(on.contains(tag.id) ? Color.white : .primary)
                            }
                            .buttonStyle(.plain)
                            .accessibilityAddTraits(on.contains(tag.id) ? .isSelected : [])
                        }
                    }
                    .padding(.vertical, 2)
                }
            }
            TextField("New tag", text: $newTag)
                .capitalization(.never)
                .submitLabel(.done)
                .onSubmit {
                    model.addTag(named: newTag, to: task)
                    newTag = ""
                }
        }
    }
}

/// Who should do it, in a shared list only (D-023: a member of the list).
struct AssigneeRow: View {
    @Environment(AppModel.self) private var model
    let task: TaskItem

    var body: some View {
        let members = model.extras.members[task.listId] ?? []
        if members.count > 1 {
            Picker(selection: Binding { task.assigneeId } set: { model.assign(task, to: $0) }) {
                Text("Nobody").tag(String?.none)
                ForEach(members, id: \.userId) { m in
                    Text(verbatim: model.name(of: m.userId) ?? "…").tag(Optional(m.userId))
                }
            } label: {
                Label("Assigned to", systemImage: "person")
            }
            .task(id: task.listId) { await model.loadMembers(task.listId) }
        }
    }
}

/// Files of the task: added from Photos or Files, opened in Quick Look.
struct AttachmentsSection: View {
    @Environment(AppModel.self) private var model
    let task: TaskItem
    @State private var photo: PhotosPickerItem?
    @State private var importing = false
    @State private var preview: URL?
    @State private var opening: String?
    @State private var failed = false

    var body: some View {
        Section("Attachments") { rows }
            .onChange(of: photo) { _, item in addPhoto(item) }
            .fileImporter(isPresented: $importing, allowedContentTypes: [.item], onCompletion: imported)
            .quickLookPreview($preview)
            .alert("The attachment could not be opened.", isPresented: $failed) { Button("OK", role: .cancel) {} }
    }

    @ViewBuilder private var rows: some View {
        let list: [Attachment] = model.extras.attachments[task.id] ?? []
        ForEach(list) { (a: Attachment) in
            AttachmentRow(attachment: a, opening: opening == a.id) { open(a) }
                .swipeActions { Button("Delete", systemImage: "trash", role: .destructive) { model.deleteAttachment(a) } }
        }
        #if os(macOS)
        MacDropZone { importing = true }
        #else
        PhotosPicker(selection: $photo, matching: .images) { Label("Add Photo", systemImage: "photo.badge.plus") }
        Button { importing = true } label: { Label("Add File", systemImage: "doc.badge.plus") }
        #endif
    }

    private func addPhoto(_ item: PhotosPickerItem?) {
        guard let item else { return }
        Task {
            if let data = try? await item.loadTransferable(type: Data.self) {
                let type: UTType = item.supportedContentTypes.first ?? .jpeg
                let ext = type.preferredFilenameExtension ?? "jpg"
                let name = "photo-\(Int(Date().timeIntervalSince1970)).\(ext)"
                model.attach(data, filename: name, mime: type.preferredMIMEType ?? "image/jpeg", to: task)
            }
            photo = nil
        }
    }

    private func imported(_ result: Result<URL, Error>) {
        guard case .success(let url) = result else { return }
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard let data = try? Data(contentsOf: url) else { failed = true; return }
        let mime = UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
        model.attach(data, filename: url.lastPathComponent, mime: mime, to: task)
    }

    private func open(_ a: Attachment) {
        opening = a.id
        Task {
            do { preview = try await model.file(for: a) } catch { failed = true }
            opening = nil
        }
    }
}

struct AttachmentRow: View {
    let attachment: Attachment
    let opening: Bool
    let open: () -> Void

    var body: some View {
        Button(action: open) {
            HStack(spacing: 10) {
                Image(systemName: attachment.mime.hasPrefix("image/") ? "photo" : "doc").foregroundStyle(.tint).accessibilityHidden(true)
                VStack(alignment: .leading) {
                    Text(verbatim: attachment.filename).lineLimit(1)
                    Text(verbatim: ByteCountFormatter.string(fromByteCount: Int64(attachment.size), countStyle: .file))
                        .font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                if opening {
                    ProgressView()
                } else if !attachment.uploaded {
                    Image(systemName: "icloud.and.arrow.up").foregroundStyle(.secondary).accessibilityLabel(Text("Uploading"))
                }
            }
        }
        .foregroundStyle(.primary)
    }
}
