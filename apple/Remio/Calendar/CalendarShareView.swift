import RemioCore
import SwiftUI

/// Sharing and settings of one calendar (IpadKalSdileni): members and roles for the owner, leaving for the others,
/// personal settings for everyone, the secret ICS link for the owner (D-091 to D-093, D-103).
struct CalendarShareView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let calendarId: String

    @State private var members: [CalMember]?
    @State private var feed: IcsFeed?
    /// Shown only right after issuing (D-103): the server keeps a hash, not the link.
    @State private var fresh: IcsFeed?
    @State private var copied = false
    @State private var query = ""
    @State private var role = CalRole.read
    @State private var found: [Person]?
    @State private var error: String?
    @State private var askLeave = false
    @State private var askReplace = false

    private var c: CalendarT? { model.cal.calMap[calendarId] }
    private var owner: Bool { c?.role == .owner }

    var body: some View {
        NavigationStack {
            Group {
                if let c { form(c) } else {
                    ContentUnavailableView("Calendar Not Found", systemImage: "calendar.badge.exclamationmark")
                }
            }
            .navigationTitle(Text(owner ? "Sharing and Settings" : "Calendar Settings"))
            .titleMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .task { await load() }
        .task(id: query) { await find() }
        .onChange(of: model.cal.calMap[calendarId] == nil) { if $1 { dismiss() } } // deleted, or left
    }

    private func form(_ c: CalendarT) -> some View {
        Form {
            Section {
                HStack(spacing: 10) {
                    CalDot(color: c.tint, size: 12)
                    Text(c.name).font(.headline)
                }
            }
            membersSection(c)
            mine(c)
            if owner, let feed, feed.available { ics(feed) }
            if let error {
                Section { Label(error, systemImage: "exclamationmark.triangle").foregroundStyle(.red) }
            }
        }
        .groupedList()
        .confirmationDialog(Text("Leave “\(c.name)”?"), isPresented: $askLeave, titleVisibility: .visible) {
            Button("Leave Calendar", role: .destructive) { run { try await model.removeCalendarMember(model.userId ?? "", from: c.id) } }
            Button("Cancel", role: .cancel) {}
        } message: { Text("Only the owner can invite you back.") }
        .confirmationDialog(Text("Replace the link?"), isPresented: $askReplace, titleVisibility: .visible) {
            Button("Replace Link", role: .destructive) { issue(feed?.detail ?? "full") }
            Button("Cancel", role: .cancel) {}
        } message: { Text("The old one stops working and subscriptions in other apps need setting up again.") }
    }

    // MARK: members

    @ViewBuilder private func membersSection(_ c: CalendarT) -> some View {
        Section {
            if members == nil { ProgressView().frame(maxWidth: .infinity) }
            ForEach(members ?? []) { m in memberRow(m) }
            if owner {
                HStack {
                    Image(systemName: "magnifyingglass").foregroundStyle(.secondary).accessibilityHidden(true)
                    TextField("Find People", text: $query)
                        .autocorrectionDisabled()
                        #if os(iOS)
                        .textInputAutocapitalization(.never)
                        #endif
                }
                Picker("Role for New Members", selection: $role) { roleOptions }
                ForEach(found ?? []) { p in
                    HStack {
                        Avatar(name: p.displayName, color: .green)
                        Text(p.displayName)
                        Spacer()
                        Button("Invite") { run { try await model.addCalendarMember(p, role: role, to: c.id); query = ""; await load() } }
                            .buttonStyle(.borderless)
                    }
                    .frame(minHeight: 44)
                }
                if found?.isEmpty == true { Text("No one found").foregroundStyle(.secondary) }
            } else if c.role != .owner {
                Button("Leave Calendar", systemImage: "rectangle.portrait.and.arrow.right", role: .destructive) { askLeave = true }
            }
        } header: {
            Text("Members")
        } footer: {
            if owner { Text("Can edit changes events, Can view sees details, Busy sees times without titles. Others see private events as Busy.") }
        }
    }

    private func memberRow(_ m: CalMember) -> some View {
        HStack(spacing: 10) {
            Avatar(name: m.displayName, color: m.role == "owner" ? .accentColor : .pink)
            Text(m.userId == model.userId ? "\(m.displayName) (you)" : m.displayName).lineLimit(1)
            Spacer(minLength: 8)
            if m.role == "owner" {
                Text("Owner").foregroundStyle(.secondary)
            } else if owner {
                Picker(selection: Binding(get: { CalRole.of(m.role) }, set: { r in setRole(m, r) })) { roleOptions } label: {
                    Text("Role: \(m.displayName)")
                }
                .labelsHidden()
                .fixedSize()
                Button { run { try await model.removeCalendarMember(m.userId, from: calendarId); await load() } } label: {
                    Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary).frame(minWidth: 44, minHeight: 44)
                }
                .buttonStyle(.borderless)
                .accessibilityLabel(Text("Remove \(m.displayName)"))
            } else {
                Text(roleTitle(CalRole.of(m.role))).foregroundStyle(.secondary)
            }
        }
        .frame(minHeight: 44)
    }

    @ViewBuilder private var roleOptions: some View {
        ForEach([CalRole.write, .read, .busy], id: \.self) { Text(roleTitle($0)).tag($0) }
    }

    private func roleTitle(_ r: CalRole) -> LocalizedStringResource {
        switch r {
        case .owner: "Owner"
        case .write: "Can edit"
        case .read: "Can view"
        case .busy: "Sees busy times only"
        }
    }

    // MARK: just for me

    @ViewBuilder private func mine(_ c: CalendarT) -> some View {
        Section {
            if c.shared {
                Toggle(isOn: Binding(get: { c.notifyChanges }, set: { model.setNotifyChanges(c, $0) })) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Notify Me About Changes")
                        Text("When others add, change or delete an event.").font(.footnote).foregroundStyle(.secondary)
                    }
                }
            }
            if c.role != .busy {
                Picker("Alert for Events", selection: Binding(get: { c.defaultAlarms.timed.first }, set: { model.setDefaultAlarms(c, timed: $0, allDay: c.defaultAlarms.allDay.first) })) {
                    Text("None").tag(Int?.none)
                    ForEach(timedAlarms, id: \.self) { Text(CalFormat.alarm($0, allDay: false)).tag(Int?.some($0)) }
                }
                Picker("Alert for All-Day Events", selection: Binding(get: { c.defaultAlarms.allDay.first }, set: { model.setDefaultAlarms(c, timed: c.defaultAlarms.timed.first, allDay: $0) })) {
                    Text("None").tag(Int?.none)
                    ForEach(allDayAlarms, id: \.self) { Text(CalFormat.alarm($0, allDay: true)).tag(Int?.some($0)) }
                }
            }
        } header: {
            Text("Just for Me")
        } footer: {
            if c.role != .busy { Text("For new events in this calendar; others have their own.") }
        }
    }

    // MARK: ICS link (D-093, D-103)

    @ViewBuilder private func ics(_ feed: IcsFeed) -> some View {
        Section {
            if let fresh, let url = fresh.url {
                Text(verbatim: url).font(.footnote.monospaced()).textSelection(.enabled)
                Text("You can see the address only now, the server does not keep it. Copy it.").font(.footnote).foregroundStyle(.secondary)
                Button(copied ? "Copied" : "Copy Link", systemImage: copied ? "checkmark" : "doc.on.doc") { copy(url) }
                if let w = fresh.webcalUrl.flatMap(URL.init(string:)) {
                    Link(destination: w) { Label("Subscribe in a Calendar App", systemImage: "calendar.badge.plus") }
                }
            }
            if feed.enabled {
                Picker("Detail", selection: Binding(get: { feed.detail ?? "full" }, set: { setDetail($0) })) {
                    Text("Full events").tag("full")
                    Text("Busy times only").tag("busy")
                }
                LabeledContent("Last Fetched") {
                    Text(feed.fetchedAt.flatMap(parseInstant).map { $0.formatted(date: .abbreviated, time: .shortened) } ?? String(localized: "never yet"))
                }
                Button("Replace Link…", systemImage: "arrow.triangle.2.circlepath") { askReplace = true }
                Button("Turn Link Off", systemImage: "xmark.circle", role: .destructive) { stop() }
            } else {
                Button("Create Link", systemImage: "link") { issue("full") }
            }
        } header: {
            Text("ICS Link")
        } footer: {
            if !feed.enabled { Text("A secret link to subscribe to the calendar in another app. Anyone who has it can see the calendar.") }
        }
    }

    // MARK: actions

    private func load() async {
        do throws(APIError) {
            members = try await model.calendarMembers(calendarId)
        } catch { members = []; show(error) }
        if owner { feed = try? await model.icsFeed(calendarId) }
    }

    private func find() async {
        let q = query.trimmingCharacters(in: .whitespaces)
        guard q.count >= 2 else { found = nil; return }
        try? await Task.sleep(for: .milliseconds(250))
        guard !Task.isCancelled else { return }
        let hits = await model.searchPeople(q)
        found = hits.filter { p in !(members ?? []).contains { $0.userId == p.id } }
    }

    private func setRole(_ m: CalMember, _ r: CalRole) {
        run {
            try await model.setCalendarRole(m.userId, role: r, in: calendarId)
            if let i = members?.firstIndex(where: { $0.userId == m.userId }) { members?[i].role = r.rawValue }
        }
    }

    private func issue(_ detail: String) {
        run {
            let f = try await model.issueIcs(calendarId, detail: detail)
            fresh = f; feed = f; copied = false
        }
    }

    private func setDetail(_ detail: String) { run { feed = try await model.setIcsDetail(calendarId, detail: detail) } }

    private func stop() {
        run {
            try await model.stopIcs(calendarId)
            feed?.enabled = false; feed?.detail = nil; fresh = nil
        }
    }

    private func copy(_ url: String) {
        #if os(iOS)
        UIPasteboard.general.string = url
        #else
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(url, forType: .string)
        #endif
        copied = true
        Task { try? await Task.sleep(for: .seconds(1.5)); copied = false }
    }

    private func run(_ work: @escaping @MainActor () async throws -> Void) {
        error = nil
        Task {
            do { try await work() } catch let e as APIError { show(e) } catch { self.error = String(localized: "Something went wrong. Try again.") }
        }
    }

    private func show(_ e: APIError) { error = e.calendarMessage }
}

/// A person's initial in a circle; the name stays next to it.
private struct Avatar: View {
    let name: String
    let color: Color
    @ScaledMetric private var size: CGFloat = 28

    var body: some View {
        Text(String(name.trimmingCharacters(in: .whitespaces).prefix(1)).uppercased())
            .font(.footnote.weight(.semibold)).foregroundStyle(.white)
            .frame(width: size, height: size)
            .background(color, in: .circle)
            .accessibilityHidden(true)
    }
}

extension APIError {
    /// What a calendar screen says when the server or the network refuses.
    var calendarMessage: String {
        switch self {
        case .network: String(localized: "No connection. Try again when you are online.")
        case .signedOut: String(localized: "You are signed out.")
        case .server(let status, let code):
            switch (status, code) {
            case (_, "invalid_ics"): String(localized: "The file is not a valid calendar (.ics).")
            case (413, _): String(localized: "The file is larger than the server allows.")
            case (403, _): String(localized: "You cannot do this in this calendar.")
            case (404, _): String(localized: "Not found. It may have been deleted.")
            case (_, "already_member"): String(localized: "Already a member.")
            default: String(localized: "The server refused it (\(code)).")
            }
        default: String(localized: "Something went wrong. Try again.")
        }
    }
}
