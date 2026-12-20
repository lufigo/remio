import RemioCore
import SwiftUI

/// An event (IphoneKalDetail, IpadKalDetail): when, where, how to join, alarms, calendar and notes. Edit and Delete only
/// for calendars the user writes to, and never for busy time (D-091).
struct EventDetailView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let ref: OccRef
    var onClose: (() -> Void)?
    @State private var editing = false
    @State private var asking = false
    /// "Find a Time" (D-108) open. Kept here: a sheet on a Section inside a List does not present reliably.
    @State private var finding = false

    private var occ: Occ? { model.cal.find(id: ref.id, rid: ref.rid) }
    @State private var attendees: EventAttendees?
    @State private var query = ""
    @State private var found: [Person]?

    var body: some View {
        Group {
            if let o = occ { content(o) } else {
                ContentUnavailableView("Event Not Found", systemImage: "calendar.badge.exclamationmark",
                                       description: Text("It was deleted or moved."))
            }
        }
        .navigationTitle(occ?.displayTitle ?? "")
        .titleMode(.inline)
        .toolbar {
            if let o = occ, model.cal.canEditOcc(o) {
                ToolbarItem(placement: .trailingBar) {
                    Button("Edit") { editing = true }.keyboardShortcut("e", modifiers: .command)
                }
            }
        }
        .sheet(isPresented: $editing) {
            if let o = occ { EventEditView(mode: .edit(o)).macSheet(width: 480, height: 640) }
        }
        .sheet(isPresented: $finding) {
            if let o = occ, let attendees { FindTimeView(occ: o, attendees: attendees).macSheet(width: 640, height: 720) }
        }
    }

    private func content(_ o: Occ) -> some View {
        List {
            Section {
                VStack(alignment: .leading, spacing: 6) {
                    Text(o.displayTitle).font(.title2.weight(.bold)).textSelection(.enabled)
                    if let place = o.ev.location, !place.isEmpty, !o.ev.busy { Text(place).foregroundStyle(.secondary) }
                    Text(CalFormat.when(o)).font(.subheadline)
                    if let tz = o.startTz, tz != TimeZone.current.identifier, !o.allDay {
                        Text("Time zone: \(tz)").font(.footnote).foregroundStyle(.secondary)
                    }
                    if let r = CalFormat.repeatLabel(o.master) {
                        Label(r, systemImage: "repeat").font(.footnote).foregroundStyle(.secondary)
                    }
                    if o.ev.status == "tentative" { Label("Tentative", systemImage: "questionmark.circle").font(.footnote).foregroundStyle(.secondary) }
                    if o.ev.status == "cancelled" { Label("Cancelled", systemImage: "xmark.circle").font(.footnote).foregroundStyle(.secondary) }
                }
                .padding(.vertical, 4)
            }
            if !o.ev.busy { links(o) }
            if let inv = o.invite { InviteAnswerSection(occ: o, invite: inv, organizer: attendees?.organizer?.displayName) }
            Section {
                // an invited guest sees the calendar of theirs in Show In above
                if o.invite == nil {
                    LabeledContent {
                        HStack(spacing: 6) { CalDot(color: o.cal.tint); Text(o.cal.name) }
                    } label: { Text("Calendar") }
                }
                if !o.ev.busy && !model.cal.canEditOcc(o) && o.invite == nil {
                    Label(model.cal.calMap[o.master.calendarId]?.readOnly == true ? LocalizedStringKey("Read-only calendar") : LocalizedStringKey("View only"), systemImage: "eye")
                        .font(.footnote).foregroundStyle(.secondary)
                }
                let alarms = model.cal.alarmsOf(o.master.id)
                if !o.ev.busy && !model.cal.canEditOcc(o) {
                    // alarms are personal: who cannot edit the event still sets their own here
                    OwnAlarmsRows(occ: o, alarms: alarms)
                } else if !alarms.isEmpty {
                    LabeledContent {
                        VStack(alignment: .trailing) {
                            ForEach(alarms) { a in Text(a.offsetMin.map { CalFormat.alarm($0, allDay: o.allDay) } ?? a.at ?? "") }
                        }
                    } label: { Text("Alerts") }
                }
                if let t = o.ev.travelMin, t > 0 {
                    LabeledContent { Text(CalFormat.duration(t)) } label: { Text("Travel Time") }
                }
                if o.ev.transparency == "free" { LabeledContent { Text("Free") } label: { Text("Show As") } }
                if o.ev.isPrivate { Label("Private", systemImage: "lock").foregroundStyle(.secondary) }
            }
            if !o.ev.notes.isEmpty, !o.ev.busy {
                Section("Notes") { Text(o.ev.notes).textSelection(.enabled) }
            }
            if !o.ev.busy { EventTasksSection(occ: o) }
            if !o.ev.busy, attendees?.attendees.isEmpty == false || !model.cal.guests(of: o.master.id).isEmpty || canInvite(o) {
                AttendeesSection(occ: o, attendees: attendees, canInvite: canInvite(o), query: $query, found: found) { finding = true }
            }
            if !o.ev.busy, !model.cal.isMember(o) || !model.cal.canEditOcc(o), o.invite == nil, !model.cal.writable.isEmpty {
                Section {
                    Menu {
                        ForEach(model.cal.writable) { c in
                            Button(c.name) { model.copyOcc(o, to: c.id) }
                        }
                    } label: {
                        Label("Copy to…", systemImage: "doc.on.doc").frame(minHeight: 44, alignment: .leading).contentShape(.rect)
                    }
                } footer: {
                    Text("A copy of this occurrence in a calendar of yours, as an event of its own.")
                }
            }
            if model.cal.canEditOcc(o), model.cal.isMember(o) {
                Section {
                    Button(role: .destructive) {
                        if o.recurring { asking = true } else { delete(o, nil) }
                    } label: { Text("Delete Event").frame(maxWidth: .infinity) }
                }
            }
        }
        .groupedList()
        .task(id: attendeeKey(o)) { await loadAttendees(o) }
        .task(id: query) { await find() }
        .confirmationDialog("This is a repeating event.", isPresented: $asking, titleVisibility: .visible) {
            // D-103: the narrowest first
            Button("Delete This Event Only", role: .destructive) { delete(o, .this) }
            Button("Delete All Future Events", role: .destructive) { delete(o, .following) }
            Button("Delete All Events", role: .destructive) { delete(o, .all) }
            Button("Cancel", role: .cancel) {}
        }
    }

    @ViewBuilder private func links(_ o: Occ) -> some View {
        let join = safeWebURL(o.ev.conferenceUrl), web = safeWebURL(o.ev.url)
        let place = o.ev.location.flatMap { $0.isEmpty ? nil : mapsURL($0) }
        if join != nil || web != nil || place != nil {
            Section {
                if let join {
                    Link(destination: join) { Label("Join Video Call", systemImage: "video") }
                }
                if let place {
                    Link(destination: place) { Label("Directions in Maps", systemImage: "map") }
                }
                if let web {
                    Link(destination: web) { Label(web.host() ?? web.absoluteString, systemImage: "link") }
                }
            }
        }
    }

    /// Who may invite: Owner and Can edit in a calendar of remio's own kind, for events whose content they see (D-091).
    private func canInvite(_ o: Occ) -> Bool {
        model.cal.isMember(o) && model.cal.canEditOcc(o) && model.cal.calMap[o.master.calendarId]?.kind == "local"
    }

    /// Changes when the attendee rows of the event do, so the names reload.
    private func attendeeKey(_ o: Occ) -> String {
        "\(o.master.id):\(model.cal.attendeesSignature(event: o.master.id))"
    }

    private func loadAttendees(_ o: Occ) async {
        guard !o.ev.busy, model.cal.isMember(o) || o.invite != nil else { attendees = nil; return }
        try? await Task.sleep(for: .milliseconds(150))
        guard !Task.isCancelled else { return }
        do throws(APIError) { attendees = try await model.attendees(of: o) } catch { attendees = nil }
    }

    private func find() async {
        let q = query.trimmingCharacters(in: .whitespaces)
        guard q.count >= 2 else { found = nil; return }
        try? await Task.sleep(for: .milliseconds(250))
        guard !Task.isCancelled else { return }
        let hits = await model.searchPeople(q)
        found = hits.filter { p in p.id != model.userId && !(attendees?.attendees ?? []).contains { $0.userId == p.id } }
    }

    private func delete(_ o: Occ, _ scope: SeriesScope?) {
        model.deleteOcc(o, scope: scope ?? .this)
        if let onClose { onClose() } else { dismiss() }
    }
}

/// My own alerts on an event I cannot edit (a read-only member, an invited guest): remove one, add one of the usual
/// offsets, at most five (D-092).
private struct OwnAlarmsRows: View {
    @Environment(AppModel.self) private var model
    let occ: Occ
    let alarms: [EventAlarm]

    var body: some View {
        let offsets = alarms.compactMap(\.offsetMin)
        let choices = (occ.allDay ? allDayAlarms : timedAlarms).filter { !offsets.contains($0) }
        ForEach(alarms) { a in
            HStack {
                Label(a.offsetMin.map { CalFormat.alarm($0, allDay: occ.allDay) } ?? a.at ?? "", systemImage: "bell")
                Spacer()
                Button {
                    model.setAlarms(eventId: occ.master.id, calendarId: occ.master.calendarId, offsets: offsets.filter { $0 != a.offsetMin })
                } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary) }
                    .buttonStyle(.borderless).frame(minWidth: 44, minHeight: 44)
                    .accessibilityLabel(Text("Remove Alert"))
            }
        }
        if alarms.count < 5, !choices.isEmpty {
            Menu {
                ForEach(choices, id: \.self) { m in
                    Button(CalFormat.alarm(m, allDay: occ.allDay)) {
                        model.setAlarms(eventId: occ.master.id, calendarId: occ.master.calendarId, offsets: offsets + [m])
                    }
                }
            } label: {
                Label("Add Alert", systemImage: "bell.badge").frame(minHeight: 44, alignment: .leading).contentShape(.rect)
            }
        }
    }
}

/// My answer to an invitation and the calendar of mine it shows in (D-091).
private struct InviteAnswerSection: View {
    @Environment(AppModel.self) private var model
    let occ: Occ
    let invite: Invite
    let organizer: String?

    var body: some View {
        Section {
            Picker("Your Answer", selection: Binding(get: { invite.response }, set: { model.respond(invite, response: $0) })) {
                Text("Accept").tag(CalResponse.accepted)
                Text("Maybe").tag(CalResponse.tentative)
                Text("Decline").tag(CalResponse.declined)
                if invite.response == .needsAction { Text("No answer").tag(CalResponse.needsAction) }
            }
            .pickerStyle(.segmented)
            .labelsHidden()
            .accessibilityLabel(Text("Your Answer"))
            .frame(minHeight: 44)
            Picker("Show In", selection: Binding(get: { invite.displayCalendarId ?? "" }, set: { model.showInvite(invite, in: $0.isEmpty ? nil : $0) })) {
                Text("Default Calendar").tag("")
                ForEach(model.cal.calendars.filter { $0.role == .owner }) { c in
                    HStack { CalDot(color: c.tint); Text(c.name) }.tag(c.id)
                }
            }
        } header: {
            Text("Your Answer")
        } footer: {
            VStack(alignment: .leading, spacing: 4) {
                if let organizer { Text("Invited by \(organizer)") }
                if !occ.master.attendeesEdit { Text("The organizer does not let attendees change the event. Your alerts are your own.") }
            }
        }
    }
}

/// The organizer and the invited with their answers; Owner and Can edit of a remio calendar invite and remove (D-091).
private struct AttendeesSection: View {
    @Environment(AppModel.self) private var model
    let occ: Occ
    let attendees: EventAttendees?
    let canInvite: Bool
    @Binding var query: String
    let found: [Person]?
    /// Opens "Find a Time" (D-108).
    let onFindTime: () -> Void
    /// Invitations by e-mail (D-107): asked once the section can invite.
    @State private var mail: Invitations?
    @State private var mailError: String?

    private var guests: [Guest] { model.cal.guests(of: occ.master.id) }
    /// The typed text as an address not invited yet, else nil.
    private var asEmail: String? {
        let e = query.trimmingCharacters(in: .whitespaces).lowercased()
        return looksLikeEmail(e) && !guests.contains { $0.email == e } ? e : nil
    }

    var body: some View {
        Section {
            rows
        } header: {
            Text("Attendees")
        } footer: {
            if let mailError { Text(LocalizedStringKey(mailError)).foregroundStyle(.red) }
        }
        .task(id: canInvite) { if canInvite, mail == nil { mail = await model.invitations() } }
    }

    @ViewBuilder private var rows: some View {
        Group {
            if let o = attendees?.organizer {
                HStack(spacing: 10) {
                    Avatar(name: o.displayName, color: .accentColor)
                    Text(o.displayName).lineLimit(1)
                    Spacer(minLength: 8)
                    Text("Organizer").foregroundStyle(.secondary)
                }
                .frame(minHeight: 44)
            }
            ForEach(attendees?.attendees ?? []) { a in
                HStack(spacing: 10) {
                    Avatar(name: a.displayName, color: .green)
                    Group { if a.userId == model.userId { Text("\(a.displayName) (you)") } else { Text(verbatim: a.displayName) } }.lineLimit(1)
                    Spacer(minLength: 8)
                    response(CalResponse.of(a.response)).font(.footnote)
                    if canInvite {
                        Button { model.uninvite(a.userId, from: occ) } label: {
                            Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary).frame(minWidth: 44, minHeight: 44)
                        }
                        .buttonStyle(.borderless)
                        .accessibilityLabel(Text("Remove \(a.displayName)"))
                    }
                }
                .frame(minHeight: 44)
            }
            // Find a Time (D-108): for anyone who may move a timed event, the organizer or an attendee allowed to edit
            if attendees?.attendees.isEmpty == false, !occ.allDay, model.cal.canEditOcc(occ) {
                Button(action: onFindTime) {
                    Label("Find a Time", systemImage: "calendar.badge.clock").frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(.rect)
                }
            }
            if canInvite {
                HStack {
                    Image(systemName: "magnifyingglass").foregroundStyle(.secondary).accessibilityHidden(true)
                    TextField("Invite People from remio or by Email", text: $query)
                        .autocorrectionDisabled()
                        .capitalization(.never)
                }
                .frame(minHeight: 44)
                ForEach(guests) { g in
                HStack(spacing: 10) {
                    Image(systemName: "envelope.fill").font(.footnote).foregroundStyle(.secondary)
                        .frame(width: 28, height: 28).background(Circle().fill(.quaternary)).accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(verbatim: g.name ?? g.email).lineLimit(1)
                        Group { if let _ = g.name { Text(verbatim: g.email) } else { Text("Invited by email") } }
                            .font(.footnote).foregroundStyle(.secondary).lineLimit(1)
                    }
                    Spacer(minLength: 8)
                    response(g.response).font(.footnote)
                    if canInvite {
                        Button { model.removeGuest(g) } label: {
                            Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary).frame(minWidth: 44, minHeight: 44)
                        }
                        .buttonStyle(.borderless)
                        .accessibilityLabel(Text("Remove \(g.name ?? g.email)"))
                    }
                }
                .frame(minHeight: 44)
                .accessibilityElement(children: .combine)
            }
            ForEach(found ?? []) { p in
                    HStack {
                        Avatar(name: p.displayName, color: .green)
                        Text(p.displayName)
                        Spacer()
                        Button("Invite") { model.invite(p.id, to: occ); query = "" }.buttonStyle(.borderless)
                    }
                    .frame(minHeight: 44)
                }
                if found?.isEmpty == true, asEmail == nil { Text("No one found").foregroundStyle(.secondary) }
                if let e = asEmail {
                    if mail?.enabled == true {
                        HStack {
                            Image(systemName: "envelope").foregroundStyle(.secondary).accessibilityHidden(true)
                            VStack(alignment: .leading, spacing: 1) {
                                Text(verbatim: e).lineLimit(1)
                                Text("They get an email invitation and answer on a remio page. A new time or place reaches them by email.")
                                    .font(.footnote).foregroundStyle(.secondary)
                            }
                            Spacer()
                            Button("Invite by Email") {
                                query = ""
                                Task { mailError = await model.inviteByEmail(e, to: occ).map(guestErrorKey) }
                            }
                            .buttonStyle(.borderless)
                        }
                        .frame(minHeight: 44)
                    } else if mail != nil {
                        Text("Invitations by email are turned off on this server.").foregroundStyle(.secondary)
                    }
                }
                if attendees?.attendees.isEmpty == false {
                    Toggle("Attendees Can Edit the Event", isOn: Binding(get: { occ.master.attendeesEdit }, set: { model.setAttendeesEdit(occ, $0) }))
                }
            }
        }
    }

    /// The text of a refusal of a guest; other codes show the generic one.
    private func guestErrorKey(_ code: String) -> String {
        switch code {
        case "imip_disabled": "Invitations by email are turned off on this server."
        case "mail_limit": "You can send at most 100 invitations by email a day, try again tomorrow."
        case "too_many_guests": "An event can have at most 50 guests invited by email."
        case "already_invited": "This address is already invited."
        default: "The change could not be saved."
        }
    }

    @ViewBuilder private func response(_ r: CalResponse) -> some View {
        switch r {
        case .accepted: Label("Accepted", systemImage: "checkmark.circle.fill").foregroundStyle(.green)
        case .tentative: Label("Maybe", systemImage: "questionmark.circle").foregroundStyle(.secondary)
        case .declined: Label("Declined", systemImage: "xmark.circle").foregroundStyle(.secondary)
        case .needsAction: Label("No answer", systemImage: "clock").foregroundStyle(.secondary)
        }

    }
}
