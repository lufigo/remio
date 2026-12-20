import RemioCore
import SwiftUI

/// A meeting type (IphoneRezTyp, MacRezTyp): what it is, where the meetings go, who hosts, when guests can book,
/// approval and questions, and the link. Cancel and Save, like the other editors.
struct BookingTypeEditView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let type: BookingType?
    let hostsMax: Int
    @State private var body_ = BookingTypeBody(title: "", calendarId: "")
    @State private var original: BookingTypeBody?
    @State private var current: BookingType?
    @State private var names: [String: String] = [:]
    @State private var status: [String: String] = [:]
    @State private var ownHours = false
    @State private var query = ""
    @State private var found: [Person] = []
    @State private var busy = false
    @State private var error: String?
    @State private var confirm: Confirm?
    @State private var confirmDiscard = false

    enum Confirm: Identifiable { case replace, delete; var id: Self { self } }

    private var dirty: Bool { original != nil && original != body_ }
    private var valid: Bool {
        !body_.title.trimmingCharacters(in: .whitespaces).isEmpty && !body_.calendarId.isEmpty
            && (!ownHours || WeekHoursEditor.valid(body_.hours ?? [:]))
    }

    var body: some View {
        NavigationStack {
            Form {
                if let error { Section { Text(error).foregroundStyle(.red) } }
                Section {
                    TextField("Name", text: $body_.title, prompt: Text("e.g. Consultation"))
                    TextField("Description", text: $body_.description, prompt: Text("What the meeting is about (optional)"), axis: .vertical)
                        .lineLimit(2...6)
                }
                Section {
                    Picker("Duration", selection: $body_.durationMin) {
                        ForEach(options([15, 20, 30, 45, 60, 90, 120], body_.durationMin), id: \.self) { Text(CalFormat.duration($0)).tag($0) }
                    }
                    Picker("Calendar", selection: $body_.calendarId) {
                        if body_.calendarId.isEmpty { Text("Choose").tag("") }
                        ForEach(model.bookingCalendars) { c in Text(c.name).tag(c.id) }
                    }
                    Picker("Location", selection: $body_.locationKind) {
                        Label("To be agreed", systemImage: "questionmark.circle").tag("none")
                        Label("Video call", systemImage: "video").tag("video")
                        Label("In person", systemImage: "mappin.and.ellipse").tag("place")
                        Label("Phone call", systemImage: "phone").tag("phone")
                    }
                    if body_.locationKind != "none" {
                        TextField(locationPrompt, text: Binding(get: { body_.location ?? "" }, set: { body_.location = $0.isEmpty ? nil : $0 }))
                    }
                } footer: {
                    if body_.locationKind == "video" { Text("Without a link of your own, the guest learns it from you by email.") }
                }
                hostsSection
                availabilitySection
                Section("Confirmation") {
                    Toggle("I Approve Each Booking", isOn: $body_.approval)
                    Toggle("Guests Can Change or Cancel", isOn: $body_.guestChanges)
                    if body_.guestChanges {
                        Picker("Until", selection: $body_.changeNoticeMin) {
                            ForEach(options([0, 60, 240, 1440, 2880], body_.changeNoticeMin), id: \.self) { Text(beforeText($0)).tag($0) }
                        }
                    }
                }
                questionsSection
                if let current { linkSection(current) }
            }
            .formStyle(.grouped)
            .navigationTitle(type == nil ? Text("New Meeting Type") : Text("Meeting Type"))
            .titleMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { if dirty { confirmDiscard = true } else { dismiss() } } }
                ToolbarItem(placement: .confirmationAction) { Button("Save", action: save).disabled(!valid || busy) }
            }
            .interactiveDismissDisabled(dirty)
            .confirmationDialog("Discard your changes?", isPresented: $confirmDiscard, titleVisibility: .visible) {
                Button("Discard Changes", role: .destructive) { dismiss() }
                Button("Keep Editing", role: .cancel) {}
            }
            .confirmationDialog(confirmTitle, isPresented: Binding(get: { confirm != nil }, set: { if !$0 { confirm = nil } }),
                                titleVisibility: .visible, presenting: confirm) { c in
                switch c {
                case .replace: Button("Replace Link", role: .destructive, action: replaceLink)
                case .delete: Button("Delete Meeting Type", role: .destructive, action: delete)
                }
                Button("Cancel", role: .cancel) {}
            } message: { c in
                switch c {
                case .replace: Text("The old link stops working at once. Meetings already booked stay.")
                case .delete: Text("The link stops working. Meetings already booked stay in your calendar.")
                }
            }
            .task(id: query) { await search() }
            .onAppear(perform: start)
        }
    }

    // MARK: sections

    @ViewBuilder private var hostsSection: some View {
        Section {
            Picker("Hosts", selection: $body_.hostsMode) {
                Text("Just Me").tag("solo")
                Text("Together").tag("collective")
                Text("Round Robin").tag("round_robin")
            }
            .pickerStyle(.segmented)
            if body_.hostsMode != "solo" {
                ForEach(body_.hosts, id: \.self) { id in
                    HStack(spacing: 10) {
                        Avatar(name: names[id] ?? "?", color: .green)
                        Text(verbatim: names[id] ?? "").lineLimit(1)
                        Spacer(minLength: 8)
                        Text(hostStatus(status[id])).font(.footnote).foregroundStyle(.secondary)
                        Button { body_.hosts.removeAll { $0 == id } } label: {
                            Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary).frame(minWidth: 44, minHeight: 44)
                        }
                        .buttonStyle(.borderless)
                        .accessibilityLabel(Text("Remove \(names[id] ?? "")"))
                    }
                }
                if body_.hosts.count < hostsMax {
                    TextField("Add a Host", text: $query, prompt: Text("Name or email"))
                        .autocorrectionDisabled()
                    ForEach(found) { p in
                        Button {
                            names[p.id] = p.displayName
                            body_.hosts.append(p.id)
                            query = ""
                        } label: {
                            Label(p.displayName, systemImage: "plus.circle").frame(minHeight: 44, alignment: .leading).contentShape(.rect)
                        }
                    }
                }
            }
        } header: {
            Text("Hosts")
        } footer: {
            switch body_.hostsMode {
            case "collective": Text("Guests see only the times when everyone is free; all of you get the event.")
            case "round_robin": Text("Each booking goes to one free host in turn.")
            default: EmptyView()
            }
        }
    }

    @ViewBuilder private var availabilitySection: some View {
        Section {
            Toggle("Own Hours for This Type", isOn: $ownHours)
                .onChange(of: ownHours) { _, on in body_.hours = on ? (body_.hours ?? defaultHours) : nil }
            if ownHours {
                WeekHoursEditor(hours: Binding(get: { body_.hours ?? [:] }, set: { body_.hours = $0 }))
            }
            Picker("Break Between Meetings", selection: $body_.bufferMin) {
                ForEach(options([0, 5, 10, 15, 30, 60], body_.bufferMin), id: \.self) { m in
                    if m == 0 { Text("None").tag(m) } else { Text(CalFormat.duration(m)).tag(m) }
                }
            }
            Picker("Book At Least", selection: $body_.noticeMin) {
                ForEach(options([0, 60, 240, 1440, 2880, 10080], body_.noticeMin), id: \.self) { Text(beforeText($0)).tag($0) }
            }
            Picker("Book Up To", selection: $body_.horizonDays) {
                ForEach(options([7, 14, 30, 60, 90, 180, 365], body_.horizonDays), id: \.self) { Text("\($0) days ahead").tag($0) }
            }
            Picker("At Most a Day", selection: Binding(get: { body_.maxPerDay ?? 0 }, set: { body_.maxPerDay = $0 == 0 ? nil : $0 })) {
                Text("No Limit").tag(0)
                ForEach(options([1, 2, 3, 4, 5, 6, 8, 10], body_.maxPerDay ?? 1), id: \.self) { Text(verbatim: "\($0)").tag($0) }
            }
        } header: {
            Text("When Guests Can Book")
        } footer: {
            if !ownHours { Text("Your free time decides: working hours and the calendars that count as busy.") }
        }
    }

    @ViewBuilder private var questionsSection: some View {
        Section {
            ForEach($body_.questions.indices, id: \.self) { i in
                VStack(alignment: .leading, spacing: 6) {
                    TextField("Question", text: $body_.questions[i].label, axis: .vertical)
                    HStack {
                        Toggle("Required", isOn: $body_.questions[i].required).fixedSize()
                        Spacer()
                        Toggle("Long Answer", isOn: $body_.questions[i].long).fixedSize()
                    }
                    .font(.subheadline)
                    #if os(iOS)
                    .toggleStyle(.button)
                    #endif
                }
                .swipeActions { Button("Delete", role: .destructive) { body_.questions.remove(at: i) } }
                .contextMenu { Button("Delete Question", systemImage: "trash", role: .destructive) { body_.questions.remove(at: i) } }
            }
            if body_.questions.count < 10 {
                Button("Add Question", systemImage: "plus") { body_.questions.append(BookingQuestion(label: "")) }
            }
        } header: {
            Text("Questions for the Guest")
        } footer: {
            Text("The guest always gives a name and an email.")
        }
    }

    @ViewBuilder private func linkSection(_ t: BookingType) -> some View {
        Section("Link") {
            Toggle("Page On", isOn: $body_.enabled)
            if let url = model.bookingLink(t.url) {
                Text(verbatim: url.absoluteString).font(.footnote.monospaced()).textSelection(.enabled).lineLimit(2)
                HStack(spacing: 12) {
                    CopyLinkButton(url: url)
                    ShareLink(item: url) { Label("Share", systemImage: "square.and.arrow.up") }
                }
                .buttonStyle(.bordered)
            }
            Button("Replace Link…", systemImage: "arrow.triangle.2.circlepath") { confirm = .replace }
        }
        Section {
            Button("Delete Meeting Type", role: .destructive) { confirm = .delete }
        }
    }

    // MARK: helpers

    private var locationPrompt: LocalizedStringKey {
        switch body_.locationKind {
        case "video": "Link to the call (optional)"
        case "place": "Address"
        default: "Phone number (optional)"
        }
    }

    private var confirmTitle: Text {
        switch confirm {
        case .replace: Text("Replace the link?")
        default: Text("Delete “\(body_.title)”?")
        }
    }

    private var defaultHours: WeekHours { WeekHoursEditor.workweek }

    /// The choices plus the current value when it is not one of them.
    private func options(_ base: [Int], _ current: Int) -> [Int] { base.contains(current) ? base : (base + [current]).sorted() }

    private func beforeText(_ m: Int) -> String {
        m == 0 ? String(localized: "Any time before") : String(localized: "\(CalFormat.duration(m)) before")
    }

    private func hostStatus(_ s: String?) -> LocalizedStringKey {
        switch s {
        case "accepted": "agreed"
        case "declined": "declined"
        case "pending": "asked"
        default: "will be asked"
        }
    }

    private func start() {
        guard original == nil else { return }
        if let type {
            body_ = BookingTypeBody(type)
            current = type
            for h in type.hosts { names[h.userId] = h.name; status[h.userId] = h.status }
            ownHours = type.hours != nil
        } else {
            body_.calendarId = model.bookingCalendars.first { $0.role == .owner }?.id ?? model.bookingCalendars.first?.id ?? ""
        }
        original = body_
    }

    private func search() async {
        let q = query.trimmingCharacters(in: .whitespaces)
        guard q.count >= 2 else { found = []; return }
        try? await Task.sleep(for: .milliseconds(250))
        guard !Task.isCancelled else { return }
        let hits = await model.searchPeople(q)
        found = hits.filter { $0.id != model.userId && $0.id != current?.ownerId && !body_.hosts.contains($0.id) }
    }

    private func save() {
        var b = body_
        b.title = b.title.trimmingCharacters(in: .whitespacesAndNewlines)
        b.description = b.description.trimmingCharacters(in: .whitespacesAndNewlines)
        b.location = b.location?.trimmingCharacters(in: .whitespaces).nilIfEmpty
        b.questions = b.questions.compactMap { q in
            let l = q.label.trimmingCharacters(in: .whitespacesAndNewlines)
            return l.isEmpty ? nil : BookingQuestion(id: q.id, label: String(l.prefix(200)), required: q.required, long: q.long)
        }
        if b.hostsMode == "solo" { b.hosts = [] }
        busy = true
        Task {
            do throws(APIError) {
                _ = try await model.saveBookingType(id: current?.id, b)
                dismiss()
            } catch { self.error = bookingError(error) }
            busy = false
        }
    }

    private func replaceLink() {
        guard let id = current?.id else { return }
        Task {
            do throws(APIError) { current = try await model.newBookingCode(id) } catch { self.error = bookingError(error) }
        }
    }

    private func delete() {
        guard let id = current?.id else { return }
        Task {
            do throws(APIError) { try await model.deleteBookingType(id); dismiss() } catch { self.error = bookingError(error) }
        }
    }
}

/// Working hours by weekday: a day on or off and its first range; further ranges (from the web) are kept as they are.
struct WeekHoursEditor: View {
    @Binding var hours: WeekHours

    static let workweek: WeekHours = Dictionary(uniqueKeysWithValues: (1...5).map { (String($0), [["09:00", "17:00"]]) })

    /// Every range starts before it ends.
    static func valid(_ h: WeekHours) -> Bool {
        h.values.allSatisfy { rs in rs.allSatisfy { r in r.count == 2 && r[0] < r[1] } }
    }

    /// ISO weekdays in the order of the region's week.
    private var days: [Int] {
        let first = Calendar.current.firstWeekday // 1 is Sunday
        return (0..<7).map { ((first + $0 + 5) % 7) + 1 }
    }

    var body: some View {
        ForEach(days, id: \.self) { d in
            let key = String(d)
            let on = !(hours[key] ?? []).isEmpty
            VStack(alignment: .leading, spacing: 4) {
                Toggle(dayName(d), isOn: Binding(get: { on }, set: { hours[key] = $0 ? [["09:00", "17:00"]] : nil }))
                if on, let r = hours[key]?.first, r.count == 2 {
                    HStack {
                        DatePicker("From", selection: time(key, 0), displayedComponents: .hourAndMinute).labelsHidden()
                        Text(verbatim: "–").foregroundStyle(.secondary)
                        DatePicker("To", selection: time(key, 1), displayedComponents: .hourAndMinute).labelsHidden()
                        Spacer(minLength: 0)
                        if (hours[key]?.count ?? 0) > 1 { Text("+\((hours[key]?.count ?? 1) - 1)").font(.footnote).foregroundStyle(.secondary) }
                    }
                    if r[0] >= r[1] { Text("The end must be after the start.").font(.footnote).foregroundStyle(.red) }
                }
            }
        }
    }

    private func dayName(_ iso: Int) -> String { Calendar.current.standaloneWeekdaySymbols[iso % 7].localizedCapitalized }

    private func time(_ key: String, _ i: Int) -> Binding<Date> {
        Binding(get: {
            let s = hours[key]?.first?[i] ?? "09:00"
            return instantOf("2001-01-01T" + s, nil)
        }, set: { d in
            guard var rs = hours[key], !rs.isEmpty, rs[0].count == 2 else { return }
            rs[0][i] = String(wallIn(d, nil).suffix(5))
            hours[key] = rs
        })
    }
}

/// Free time (IphoneRezVolno): whether busy time counts at all, which calendars make me busy, who may see it, and the
/// working hours booking pages and "Find a Time" use. Each change is saved at once.
struct FreeTimeView: View {
    @Environment(AppModel.self) private var model
    @State private var a: Availability?
    @State private var error: String?
    @State private var saving: Task<Void, Never>?

    var body: some View {
        Form {
            if let error { Section { Text(error).foregroundStyle(.red) } }
            if let a {
                Section {
                    Toggle("Count My Free Time", isOn: bind(\.enabled))
                } footer: {
                    Text("Booking pages offer only times when you are free, and people on this server can find a time with you.")
                }
                Section {
                    ForEach(model.cal.calendars.filter { $0.kind != "holidays" }) { c in
                        Toggle(isOn: Binding(get: { a.calendarIds.contains(c.id) }, set: { on in
                            var ids = a.calendarIds.filter { $0 != c.id }
                            if on { ids.append(c.id) }
                            update { $0.calendarIds = ids }
                        })) {
                            Label { Text(c.name) } icon: { Image(systemName: "circle.fill").foregroundStyle(c.tint) }
                        }
                    }
                } header: {
                    Text("Calendars That Make Me Busy")
                }
                Section {
                    Picker("Who Sees When I Am Busy", selection: bind(\.visibility)) {
                        Text("Nobody").tag("nobody")
                        Text("People on This Server").tag("instance")
                    }
                    #if os(iOS)
                    .pickerStyle(.inline)
                    #endif
                    .disabled(!a.enabled || !a.freeBusyAllowed)
                } footer: {
                    if !a.freeBusyAllowed { Text("The admin does not allow sharing busy time on this server.") }
                    else { Text("They see only busy or free, never the events.") }
                }
                Section {
                    WeekHoursEditor(hours: Binding(get: { a.hours }, set: { h in update { $0.hours = h } }))
                } header: {
                    Text("Working Hours")
                } footer: {
                    Text("Time zone: \(a.timezone ?? TimeZone.current.identifier)")
                }
            } else if error == nil {
                ProgressView().frame(maxWidth: .infinity)
            }
        }
        .formStyle(.grouped)
        .navigationTitle("Free Time")
        .titleMode(.inline)
        .task { await load() }
    }

    private func bind<T>(_ k: WritableKeyPath<Availability, T>) -> Binding<T> {
        Binding(get: { a![keyPath: k] }, set: { v in update { $0[keyPath: k] = v } })
    }

    /// Changes the settings here at once and saves them shortly after (a time picker changes them while it turns);
    /// a refusal brings back what the server has.
    private func update(_ change: (inout Availability) -> Void) {
        guard var next = a else { return }
        change(&next)
        a = next
        guard WeekHoursEditor.valid(next.hours) else { return }
        saving?.cancel()
        saving = Task {
            try? await Task.sleep(for: .milliseconds(500))
            guard !Task.isCancelled else { return }
            do throws(APIError) { a = try await model.saveAvailability(next); error = nil }
            catch { self.error = bookingError(error); await load() }
        }
    }

    private func load() async {
        do throws(APIError) {
            var got = try await model.availability()
            if got.timezone == nil && got.hours.isEmpty { got.hours = WeekHoursEditor.workweek } // never saved yet
            a = got
        } catch { self.error = bookingError(error) }
    }
}
