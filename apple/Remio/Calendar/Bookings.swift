import RemioCore
import SwiftUI

// Booking pages and free time (D-108): meeting types with a public link, requests to approve, invitations to host.
// All REST like the web; the event of a confirmed booking comes with the next sync.

extension AppModel {
    func bookingInfo() async throws(APIError) -> BookingInfo {
        guard let api else { throw .signedOut }
        return try await api.bookingInfo()
    }

    func bookingTypes() async throws(APIError) -> [BookingType] {
        guard let api else { throw .signedOut }
        return try await api.bookingTypes()
    }

    /// A new type (with the device's zone, for free time the user has not set yet) or a change of one of mine.
    func saveBookingType(id: String?, _ body: BookingTypeBody) async throws(APIError) -> BookingType {
        guard let api else { throw .signedOut }
        if let id { return try await api.updateBookingType(id, body) }
        var b = body
        b.timezone = TimeZone.current.identifier
        return try await api.createBookingType(b)
    }

    func deleteBookingType(_ id: String) async throws(APIError) {
        guard let api else { throw .signedOut }
        try await api.deleteBookingType(id)
    }

    func newBookingCode(_ id: String) async throws(APIError) -> BookingType {
        guard let api else { throw .signedOut }
        return try await api.newBookingCode(id)
    }

    func answerHost(_ id: String, accept: Bool, calendarId: String?) async throws(APIError) -> BookingType {
        guard let api else { throw .signedOut }
        return try await api.answerHost(id, accept: accept, calendarId: calendarId)
    }

    func bookings(_ scope: String) async throws(APIError) -> [Booking] {
        guard let api else { throw .signedOut }
        let list = try await api.bookings(scope: scope)
        if scope == "pending" { bookingPending = list.count }
        return list
    }

    /// Approve, decline, suggest another time or cancel; the event changes with the sync after it.
    func decideBooking(_ id: String, _ action: BookingAction) async throws(APIError) {
        guard let api else { throw .signedOut }
        try await api.decideBooking(id, action)
        await sync()
    }

    func refreshBookingPending() async { _ = try? await bookings("pending") }

    func availability() async throws(APIError) -> Availability {
        guard let api else { throw .signedOut }
        return try await api.availability()
    }

    func saveAvailability(_ a: Availability) async throws(APIError) -> Availability {
        guard let api else { throw .signedOut }
        return try await api.setAvailability(enabled: a.enabled, visibility: a.visibility, calendarIds: a.calendarIds, hours: a.hours,
                                              timezone: a.timezone ?? TimeZone.current.identifier)
    }

    func freeBusy(_ ids: [String], from: Date, to: Date, exclude: String?) async throws(APIError) -> FreeBusy {
        guard let api else { throw .signedOut }
        return try await api.freeBusy(userIds: ids, from: from, to: to, excludeEventId: exclude)
    }

    /// A type's public page as a full address: the server gives a relative one when it has no public address set.
    func bookingLink(_ url: String) -> URL? {
        if url.hasPrefix("https://") || url.hasPrefix("http://") { return URL(string: url) }
        guard let base = serverURL?.absoluteString else { return nil }
        return URL(string: (base.hasSuffix("/") ? String(base.dropLast()) : base) + url)
    }

    /// Calendars meetings can go to: my own remio calendars and the ones I edit (not subscriptions, holidays or CalDAV).
    var bookingCalendars: [CalendarT] { cal.calendars.filter { $0.kind == "local" && ($0.role == .owner || $0.role == .write) } }
}

/// What a booking screen says when the server refuses.
func bookingError(_ e: APIError) -> String {
    switch e.code {
    case "not_pending": String(localized: "This request has already been decided.")
    case "not_active": String(localized: "This meeting is no longer active.")
    case "too_many": String(localized: "You cannot have more meeting types.")
    case "bad_calendar": String(localized: "Choose one of your own calendars.")
    default: e.calendarMessage
    }
}

/// The page under the calendars: bookings, or free time straight away.
enum BookingsStart: String, Identifiable { case home, freeTime; var id: String { rawValue } }

/// The scheduling rows of the calendars list: bookings (with the requests waiting) and free time.
struct SchedulingSection: View {
    @Environment(AppModel.self) private var model
    @State private var open: BookingsStart?

    var body: some View {
        Section("Scheduling") {
            // The sheet and the task hang on one row: on a Section inside a List they are copied to every row,
            // and the sheet then opens only on the second tap.
            row("Bookings", "calendar.badge.clock", .home)
                .badge(model.bookingPending)
                .task { await model.refreshBookingPending() }
                .sheet(item: $open, onDismiss: { Task { await model.refreshBookingPending() } }) { s in
                    BookingsSheet(start: s).macSheet(width: 520, height: 680)
                }
            row("Free Time", "clock", .freeTime)
        }
    }

    private func row(_ title: LocalizedStringKey, _ symbol: String, _ s: BookingsStart) -> some View {
        Button { open = s } label: {
            Label(title, systemImage: symbol).frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(.rect)
        }
        .buttonStyle(.plain)
    }
}

/// Bookings in a sheet of its own (iPhone, iPad and the Mac sidebar).
struct BookingsSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let start: BookingsStart

    var body: some View {
        NavigationStack {
            Group {
                switch start {
                case .home: BookingsView { id in dismiss(); model.eventToOpen = EventTarget(id: id, rid: nil) }
                case .freeTime: FreeTimeView()
                }
            }
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
    }
}

/// Bookings (IphoneRezTypy, MacRezNastaveni): requests waiting, invitations to host, meeting types with their links,
/// the meetings ahead and free time.
struct BookingsView: View {
    @Environment(AppModel.self) private var model
    /// Shows a booked meeting's event in the calendar.
    var openEvent: (String) -> Void = { _ in }
    @State private var info: BookingInfo?
    @State private var types: [BookingType] = []
    @State private var pending: [Booking] = []
    @State private var upcoming: [Booking] = []
    @State private var past: [Booking]?
    @State private var loaded = false
    @State private var error: String?
    @State private var editing: TypeEdit?
    @State private var hosting: BookingType?
    @State private var cancelling: Booking?

    private var myId: String? { model.userId }
    /// Mine, and the ones I host after agreeing.
    private var shownTypes: [BookingType] { types.filter { $0.mine || $0.hosts.contains { $0.userId == myId && $0.status == "accepted" } } }
    private var invites: [BookingType] { types.filter { !$0.mine && $0.hosts.contains { $0.userId == myId && $0.status == "pending" } } }

    var body: some View {
        List {
            if let error { Section { Text(error).foregroundStyle(.red) } }
            if info?.available == false {
                Section { Text("Booking pages are turned off on this server.").foregroundStyle(.secondary) }
            }
            if !pending.isEmpty {
                Section("Waiting for Approval") {
                    ForEach(pending) { b in NavigationLink(value: b) { BookingRow(booking: b, waiting: true) } }
                }
            }
            if !invites.isEmpty {
                Section("Invitations to Host") {
                    ForEach(invites) { t in hostInvite(t) }
                }
            }
            if info?.available != false {
                Section {
                    ForEach(shownTypes) { t in typeRow(t) }
                    if loaded && shownTypes.isEmpty {
                        Text("Create a meeting type and send its link. Guests pick a time when you are free.").foregroundStyle(.secondary)
                    }
                    Button { editing = TypeEdit(type: nil) } label: {
                        Label("New Meeting Type", systemImage: "plus").frame(minHeight: 44, alignment: .leading).contentShape(.rect)
                    }
                    .disabled(types.filter(\.mine).count >= (info?.typesMax ?? 50))
                } header: {
                    Text("Meeting Types")
                }
            }
            if !upcoming.isEmpty {
                Section("Upcoming") {
                    ForEach(upcoming) { b in
                        NavigationLink(value: b) { BookingRow(booking: b, waiting: false) }
                            .swipeActions { if b.status == "confirmed" { Button("Cancel Meeting", role: .destructive) { cancelling = b } } }
                    }
                }
            }
            Section {
                if let past {
                    if past.isEmpty { Text("No meetings in the last 90 days.").foregroundStyle(.secondary) }
                    ForEach(past) { b in NavigationLink(value: b) { BookingRow(booking: b, waiting: false) } }
                } else if loaded {
                    Button("Show Past Meetings") { Task { await loadPast() } }
                }
            } header: {
                if past != nil { Text("Past") }
            }
            Section("Free Time") {
                NavigationLink {
                    FreeTimeView()
                } label: {
                    Label("Free Time", systemImage: "clock")
                }
            }
        }
        .groupedList()
        .navigationTitle("Bookings")
        .titleMode(.inline)
        .navigationDestination(for: Booking.self) { b in
            BookingRequestView(booking: b, type: types.first { $0.id == b.typeId }, openEvent: openEvent) { Task { await load() } }
        }
        .task { await load() }
        .refreshable { await load() }
        .sheet(item: $editing, onDismiss: { Task { await load() } }) { e in
            BookingTypeEditView(type: e.type, hostsMax: info?.hostsMax ?? 10).macSheet(width: 520, height: 720)
        }
        .confirmationDialog(Text("Which calendar should the meetings go to?"), isPresented: Binding(get: { hosting != nil }, set: { if !$0 { hosting = nil } }),
                            titleVisibility: .visible, presenting: hosting) { t in
            ForEach(model.bookingCalendars) { c in Button(c.name) { answer(t, accept: true, calendar: c.id) } }
        }
        .confirmationDialog(Text("Cancel the meeting with \(cancelling?.guestName ?? "")?"), isPresented: Binding(get: { cancelling != nil }, set: { if !$0 { cancelling = nil } }),
                            titleVisibility: .visible, presenting: cancelling) { b in
            Button("Cancel Meeting", role: .destructive) { decide(b, .cancel) }
            Button("Keep", role: .cancel) {}
        } message: { _ in
            Text("The guest gets an email and the event is removed from your calendar.")
        }
    }

    // MARK: rows

    @ViewBuilder private func typeRow(_ t: BookingType) -> some View {
        let link = model.bookingLink(t.url)
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline) {
                Text(verbatim: t.title).font(.headline).lineLimit(2)
                Spacer(minLength: 8)
                HostAvatars(type: t)
            }
            Text(typeMeta(t)).font(.subheadline).foregroundStyle(.secondary)
            if !t.mine { Text("You host for \(t.ownerName)").font(.footnote).foregroundStyle(.secondary) }
            let waiting = t.hosts.filter { $0.status == "pending" }.count
            if t.mine && waiting > 0 { Text("Hosts not agreed yet: \(waiting)").font(.footnote).foregroundStyle(.orange) }
            if !t.enabled { Text("The page is off").font(.footnote).foregroundStyle(.secondary) }
            else if !t.usable { Text("Guests cannot book yet: check the calendar, hours and hosts.").font(.footnote).foregroundStyle(.orange) }
            if let link, t.enabled {
                HStack(spacing: 12) {
                    CopyLinkButton(url: link)
                    ShareLink(item: link) { Label("Share", systemImage: "square.and.arrow.up") }
                }
                .buttonStyle(.bordered)
                .controlSize(.small)
            }
        }
        .padding(.vertical, 4)
        .contentShape(.rect)
        .onTapGesture { if t.mine { editing = TypeEdit(type: t) } }
        .accessibilityAction(named: Text("Edit")) { if t.mine { editing = TypeEdit(type: t) } }
        .contextMenu {
            if t.mine { Button("Edit…", systemImage: "pencil") { editing = TypeEdit(type: t) } }
            else { Button("Stop Hosting", systemImage: "person.badge.minus", role: .destructive) { answer(t, accept: false, calendar: nil) } }
        }
    }

    private func hostInvite(_ t: BookingType) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("\(t.ownerName) asks you to host “\(t.title)”").fixedSize(horizontal: false, vertical: true)
            Text(typeMeta(t)).font(.subheadline).foregroundStyle(.secondary)
            HStack(spacing: 12) {
                Button("Agree") { hosting = t }.buttonStyle(.borderedProminent)
                Button("Decline", role: .destructive) { answer(t, accept: false, calendar: nil) }.buttonStyle(.bordered)
            }
        }
        .padding(.vertical, 4)
    }

    private func typeMeta(_ t: BookingType) -> String {
        var parts = [CalFormat.duration(t.durationMin)]
        switch t.hostsMode {
        case "collective": parts.append(String(localized: "Everyone"))
        case "round_robin": parts.append(String(localized: "Round robin"))
        default: break
        }
        if t.approval { parts.append(String(localized: "you approve")) }
        return parts.joined(separator: " · ")
    }

    // MARK: loading and actions

    private func load() async {
        do {
            async let i = model.bookingInfo()
            async let ts = model.bookingTypes()
            async let p = model.bookings("pending")
            async let u = model.bookings("upcoming")
            info = try await i
            types = try await ts
            pending = try await p
            upcoming = try await u.filter { $0.status != "pending" }
            if past != nil { await loadPast() }
            error = nil
        } catch {
            self.error = (error as? APIError).map(bookingError) ?? String(localized: "Something went wrong. Try again.")
        }
        loaded = true
    }

    private func loadPast() async {
        do throws(APIError) { past = try await model.bookings("past") } catch { self.error = bookingError(error) }
    }

    private func answer(_ t: BookingType, accept: Bool, calendar: String?) {
        Task {
            do throws(APIError) { _ = try await model.answerHost(t.id, accept: accept, calendarId: calendar); await load() }
            catch { self.error = bookingError(error) }
        }
    }

    private func decide(_ b: Booking, _ a: BookingAction) {
        Task {
            do throws(APIError) { try await model.decideBooking(b.id, a); await load() }
            catch { self.error = bookingError(error) }
        }
    }
}

/// A type to edit; nil makes a new one.
struct TypeEdit: Identifiable {
    let type: BookingType?
    var id: String { type?.id ?? "new" }
}

/// One booking: the guest, the type and the time.
struct BookingRow: View {
    let booking: Booking
    let waiting: Bool

    var body: some View {
        HStack(spacing: 10) {
            Avatar(name: booking.guestName, color: waiting ? .orange : .accentColor)
            VStack(alignment: .leading, spacing: 2) {
                Text(verbatim: booking.guestName).lineLimit(1)
                Text(verbatim: "\(booking.typeTitle) · \(bookingWhen(booking))").font(.subheadline).foregroundStyle(.secondary).lineLimit(2)
            }
            Spacer(minLength: 0)
            if booking.status != "confirmed" { StatusTag(status: booking.status) }
        }
        .frame(minHeight: 44)
    }
}

/// "Mon 21 Dec · 10:00–10:30", with the year when it is not this one.
func bookingWhen(_ b: Booking) -> String {
    let s = b.startAt, e = b.endAt
    let day = Calendar.current.isDate(s, equalTo: Date(), toGranularity: .year)
        ? s.formatted(.dateTime.weekday(.abbreviated).day().month(.abbreviated))
        : s.formatted(.dateTime.weekday(.abbreviated).day().month(.abbreviated).year())
    return "\(day) · \(CalFormat.time(s))–\(CalFormat.time(e))"
}

/// The state of a booking as a small tag; never colour alone (D-103).
struct StatusTag: View {
    let status: String

    var body: some View {
        Text(text).font(.caption.weight(.medium))
            .padding(.horizontal, 8).padding(.vertical, 3)
            .background(tint.opacity(0.15), in: .capsule)
            .foregroundStyle(tint)
    }

    private var text: LocalizedStringKey {
        switch status {
        case "pending": "waiting for you"
        case "proposed": "new time suggested"
        case "declined": "declined"
        case "cancelled": "cancelled"
        default: "confirmed"
        }
    }

    private var tint: Color {
        switch status {
        case "pending": .orange
        case "declined", "cancelled": .secondary
        default: .accentColor
        }
    }
}

/// The hosts of a type as initials, the owner first.
struct HostAvatars: View {
    let type: BookingType

    var body: some View {
        HStack(spacing: -6) {
            Avatar(name: type.ownerName, color: .accentColor)
            ForEach(type.hosts.filter { $0.status == "accepted" }.prefix(3)) { h in Avatar(name: h.name, color: .green) }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("Hosts: \(([type.ownerName] + type.hosts.filter { $0.status == "accepted" }.map(\.name)).joined(separator: ", "))"))
    }
}

/// Copies a link and says so for a moment.
struct CopyLinkButton: View {
    let url: URL
    @State private var copied = false

    var body: some View {
        Button {
            #if os(iOS)
            UIPasteboard.general.url = url
            #else
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(url.absoluteString, forType: .string)
            #endif
            copied = true
            Task { try? await Task.sleep(for: .seconds(1.5)); copied = false }
        } label: {
            Label(copied ? "Copied" : "Copy Link", systemImage: copied ? "checkmark" : "doc.on.doc")
        }
    }
}

/// A request or a booked meeting (IphoneRezZadost): the guest, the time, the answers, and what the host can do.
struct BookingRequestView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let booking: Booking
    let type: BookingType?
    var openEvent: (String) -> Void
    var changed: () -> Void
    @State private var asking: BookingAction?
    @State private var busy = false
    @State private var error: String?

    var body: some View {
        List {
            Section {
                HStack(spacing: 12) {
                    Avatar(name: booking.guestName, color: booking.status == "pending" ? .orange : .accentColor)
                    Text(verbatim: booking.guestName).font(.title3.weight(.semibold)).lineLimit(2)
                    Spacer(minLength: 8)
                    StatusTag(status: booking.status)
                }
                .frame(minHeight: 44)
                Label(bookingWhen(booking), systemImage: "calendar")
                if let type { Label(locationText(type), systemImage: locationSymbol(type.locationKind)) }
                if !booking.guestTz.isEmpty, booking.guestTz != TimeZone.current.identifier,
                   let tz = TimeZone(identifier: booking.guestTz) {
                    Label("For the guest: \(booking.startAt.formatted(Date.FormatStyle(date: .omitted, time: .shortened, timeZone: tz))) (\(booking.guestTz))",
                          systemImage: "globe")
                }
                LabeledContent("Email") { Text(verbatim: booking.guestEmail).textSelection(.enabled) }
            } footer: {
                if booking.status == "pending" {
                    Text("\(booking.typeTitle) · the time is held until you decide and the guest sees “waiting for confirmation”.")
                }
            }
            if !booking.answers.isEmpty {
                Section("Answers") {
                    ForEach(Array(booking.answers.enumerated()), id: \.offset) { _, a in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(verbatim: a.label).font(.footnote).foregroundStyle(.secondary)
                            Text(verbatim: a.answer.isEmpty ? "—" : a.answer).textSelection(.enabled)
                        }
                    }
                }
            }
            if let error { Section { Text(error).foregroundStyle(.red) } }
            if booking.status == "pending" {
                Section {
                    Button { decide(.approve) } label: { Text("Approve").frame(maxWidth: .infinity, minHeight: 36) }
                        .buttonStyle(.borderedProminent)
                    Button { asking = .propose } label: { Text("Suggest Another Time").frame(maxWidth: .infinity, minHeight: 36) }
                        .buttonStyle(.bordered)
                    Button(role: .destructive) { asking = .decline } label: { Text("Decline").frame(maxWidth: .infinity, minHeight: 36) }
                }
                .disabled(busy)
                .listRowBackground(Color.clear)
                .listRowSeparator(.hidden)
            } else if booking.status == "confirmed" {
                Section {
                    if let id = booking.eventId {
                        Button("Show in Calendar", systemImage: "calendar") { openEvent(id) }
                    }
                    if booking.endAt > Date() {
                        Button("Cancel Meeting", systemImage: "xmark.circle", role: .destructive) { asking = .cancel }.disabled(busy)
                    }
                }
            }
        }
        .groupedList()
        .navigationTitle(booking.status == "pending" ? Text("Booking Request") : Text("Booking"))
        .titleMode(.inline)
        .confirmationDialog(question, isPresented: Binding(get: { asking != nil }, set: { if !$0 { asking = nil } }), titleVisibility: .visible,
                            presenting: asking) { a in
            switch a {
            case .propose: Button("Send") { decide(.propose) }
            case .decline: Button("Decline", role: .destructive) { decide(.decline) }
            default: Button("Cancel Meeting", role: .destructive) { decide(.cancel) }
            }
            Button("Back", role: .cancel) {}
        } message: { a in
            switch a {
            case .propose: Text("The guest gets an email with a link to pick another time. The request stays held until then.")
            case .decline: Text("The guest gets an email and the time is free again.")
            default: Text("The guest gets an email and the event is removed from your calendar.")
            }
        }
    }

    private var question: Text {
        switch asking {
        case .propose: Text("Ask \(booking.guestName) to pick another time?")
        case .decline: Text("Decline the request from \(booking.guestName)?")
        default: Text("Cancel the meeting with \(booking.guestName)?")
        }
    }

    private func decide(_ a: BookingAction) {
        busy = true
        Task {
            do throws(APIError) {
                try await model.decideBooking(booking.id, a)
                changed()
                dismiss()
            } catch { self.error = bookingError(error) }
            busy = false
        }
    }
}

func locationSymbol(_ kind: String) -> String {
    switch kind {
    case "video": "video"
    case "place": "mappin.and.ellipse"
    case "phone": "phone"
    default: "questionmark.circle"
    }
}

func locationText(_ t: BookingType) -> String {
    let place = t.location?.trimmingCharacters(in: .whitespaces).nilIfEmpty
    switch t.locationKind {
    case "video": return place ?? String(localized: "Video call")
    case "place": return place ?? String(localized: "In person")
    case "phone": return place ?? String(localized: "Phone call")
    default: return String(localized: "To be agreed")
    }
}

extension String {
    var nilIfEmpty: String? { isEmpty ? nil : self }
}
