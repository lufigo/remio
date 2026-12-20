import RemioCore
import SwiftUI

/// "Find a Time" (IphoneRezNajit, MacRezNajit): the busy time of the people invited for a day, suggestions when
/// everyone known is free, and Use to move the event there. People who do not share busy time are left out, and the
/// screen says so.
struct FindTimeView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let occ: Occ
    let attendees: EventAttendees
    @State private var day = ""
    @State private var start = Date()
    @State private var duration = 30
    @State private var workOnly = true
    @State private var busy: [String: FreeBusyUser] = [:]
    @State private var hours: WeekHours?
    @State private var hoursKnown = false
    @State private var error: String?
    @State private var askScope = false

    struct Person: Identifiable, Hashable { let id: String; let name: String }

    /// Me, the organizer and everyone who has not declined, at most 20 (the server's limit).
    private var people: [Person] {
        var out: [Person] = []
        func add(_ id: String, _ name: String) { if !out.contains(where: { $0.id == id }) { out.append(Person(id: id, name: name)) } }
        if let me = model.userId { add(me, String(localized: "You")) }
        if let o = attendees.organizer { add(o.userId, o.displayName) }
        for a in attendees.attendees where a.response != "declined" { add(a.userId, a.displayName) }
        return Array(out.prefix(20))
    }

    private var known: [[FindTime.Block]] { busy.values.filter(\.known).map { $0.busy.map(FindTime.Block.init) } }
    private var unknown: [Person] { people.filter { busy[$0.id].map { !$0.known } ?? false } }
    private var end: Date { start.addingTimeInterval(TimeInterval(duration * 60)) }

    private var suggestions: [Date] {
        guard !busy.isEmpty else { return [] }
        return FindTime.suggestions(known: known, from: day, zone: .current, durationMin: duration, hours: hours, hoursKnown: hoursKnown,
                                    workOnly: workOnly, now: Date())
    }

    /// The hours the grid shows: working hours of the day, or 8 to 20.
    private var window: (Int, Int) {
        guard workOnly else { return (8, 20) }
        let rs = hoursKnown ? FindTime.ranges(hours, day: day) : [(start: 480, end: 1080)]
        guard let a = rs.map(\.start).min(), let b = rs.map(\.end).max() else { return (8, 18) }
        return (a / 60, (b + 59) / 60)
    }

    var body: some View {
        NavigationStack {
            List {
                if let error { Section { Text(error).foregroundStyle(.red) } }
                Section { dayChips }
                Section { grid } footer: { legend }
                Section {
                    DatePicker("Start", selection: $start, displayedComponents: .hourAndMinute)
                    Picker("Duration", selection: $duration) {
                        ForEach(Set([15, 30, 45, 60, 90, 120, duration]).sorted(), id: \.self) { Text(CalFormat.duration($0)).tag($0) }
                    }
                    Toggle("Working Hours Only", isOn: $workOnly)
                }
                Section {
                    ForEach(suggestions, id: \.self) { s in
                        Button { setStart(s) } label: {
                            HStack {
                                Text(verbatim: "\(CalFormat.shortDay(localDate(s))) · \(CalFormat.time(s))–\(CalFormat.time(s.addingTimeInterval(TimeInterval(duration * 60))))")
                                Spacer()
                                if s == start { Image(systemName: "checkmark").foregroundStyle(.tint).accessibilityLabel(Text("Chosen")) }
                            }
                            .frame(minHeight: 44).contentShape(.rect)
                        }
                        .buttonStyle(.plain)
                    }
                    if !busy.isEmpty && suggestions.isEmpty { Text("No common free time in the next 8 days.").foregroundStyle(.secondary) }
                } header: {
                    Text("Times When Everyone Is Free")
                } footer: {
                    if !unknown.isEmpty {
                        Text("Not sharing free time: \(unknown.map(\.name).formatted(.list(type: .and))). The suggestions leave them out.")
                    }
                }
            }
            .groupedList()
            .navigationTitle("Find a Time")
            .titleMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Use") { if occ.recurring { askScope = true } else { use(nil) } } }
            }
            .confirmationDialog("This is a repeating event.", isPresented: $askScope, titleVisibility: .visible) {
                // D-103: the narrowest first
                Button("Save for This Event Only") { use(.this) }
                Button("Save for Future Events") { use(.following) }
                Button("Save for All Events") { use(.all) }
                Button("Cancel", role: .cancel) {}
            }
            .onAppear(perform: begin)
            .task(id: day) { await load() }
        }
    }

    // MARK: parts

    private var dayChips: some View {
        ScrollViewReader { proxy in
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(0..<14, id: \.self) { i in
                        let d = addDays(CalDay.today(), i)
                        let on = d == day
                        Button { pick(d) } label: {
                            Text(verbatim: CalFormat.shortDay(d)).font(.subheadline.weight(on ? .semibold : .regular))
                                .padding(.horizontal, 12).frame(minHeight: 36)
                                .background(on ? AnyShapeStyle(.tint.opacity(0.18)) : AnyShapeStyle(.clear), in: .capsule)
                                .overlay { Capsule().strokeBorder(on ? AnyShapeStyle(.tint) : AnyShapeStyle(.separator)) }
                                .contentShape(.capsule)
                        }
                        .buttonStyle(.plain)
                        .accessibilityAddTraits(on ? .isSelected : [])
                        .id(d)
                    }
                }
                .padding(.vertical, 4)
            }
            .onAppear { proxy.scrollTo(day, anchor: .center) }
        }
        .listRowInsets(EdgeInsets(top: 4, leading: 12, bottom: 4, trailing: 12))
    }

    private var grid: some View {
        let (h0, h1) = window
        let span = Double(max(1, h1 - h0) * 3600)
        let dayStart = instantOf(day + String(format: "T%02d:00", h0), nil)
        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 0) {
                Color.clear.frame(width: 96)
                GeometryReader { g in
                    ForEach(h0...h1, id: \.self) { h in
                        Text(verbatim: "\(h)").font(.caption2).foregroundStyle(.secondary)
                            .position(x: g.size.width * Double(h - h0) / Double(max(1, h1 - h0)), y: 7)
                    }
                }
                .frame(height: 14)
            }
            ForEach(people) { p in
                HStack(spacing: 0) {
                    Text(verbatim: p.name).font(.subheadline).lineLimit(1).frame(width: 96, alignment: .leading)
                    GeometryReader { g in
                        let w = g.size.width
                        let u = busy[p.id]
                        ZStack(alignment: .leading) {
                            RoundedRectangle(cornerRadius: 6).fill(.quaternary.opacity(u?.known == false ? 1 : 0.5))
                            if let u, u.known {
                                ForEach(Array(u.busy.enumerated()), id: \.offset) { _, b in
                                    let s = max(0, isoDate(b.start).timeIntervalSince(dayStart)), e = min(span, isoDate(b.end).timeIntervalSince(dayStart))
                                    if e > s {
                                        RoundedRectangle(cornerRadius: 4).fill(Color.accentColor.opacity(0.55))
                                            .frame(width: w * (e - s) / span).offset(x: w * s / span)
                                    }
                                }
                            } else if u?.known == false {
                                Text("does not share free time").font(.caption).foregroundStyle(.secondary).frame(maxWidth: .infinity)
                            }
                            let s = start.timeIntervalSince(dayStart), e = end.timeIntervalSince(dayStart)
                            if e > 0 && s < span {
                                RoundedRectangle(cornerRadius: 6).strokeBorder(Color.orange, lineWidth: 2)
                                    .frame(width: max(4, w * (min(e, span) - max(s, 0)) / span)).offset(x: w * max(s, 0) / span)
                            }
                        }
                        .contentShape(.rect)
                        .onTapGesture { loc in
                            let m = Int((loc.x / w * span / 60 / 15).rounded(.down)) * 15
                            setStart(dayStart.addingTimeInterval(TimeInterval(m * 60)))
                        }
                    }
                    .frame(height: 32)
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(Text(verbatim: p.name))
                .accessibilityValue(accessibleBusy(p))
            }
        }
        .padding(.vertical, 6)
    }

    private var legend: some View {
        HStack(spacing: 16) {
            Label { Text("busy") } icon: { RoundedRectangle(cornerRadius: 3).fill(Color.accentColor.opacity(0.55)).frame(width: 14, height: 14) }
            Label { Text("chosen time") } icon: { RoundedRectangle(cornerRadius: 3).strokeBorder(Color.orange, lineWidth: 2).frame(width: 14, height: 14) }
        }
        .font(.footnote)
    }

    private func accessibleBusy(_ p: Person) -> Text {
        guard let u = busy[p.id] else { return Text(verbatim: "") }
        guard u.known else { return Text("does not share free time") }
        if u.busy.isEmpty { return Text("free all day") }
        let parts = u.busy.filter { localDate(isoDate($0.start)) == day || localDate(isoDate($0.end)) == day }
            .map { "\(CalFormat.time(isoDate($0.start)))–\(CalFormat.time(isoDate($0.end)))" }
        return parts.isEmpty ? Text("free all day") : Text("busy \(parts.formatted(.list(type: .and)))")
    }

    // MARK: actions

    private func begin() {
        guard day.isEmpty else { return }
        duration = max(5, Int(occ.endAt.timeIntervalSince(occ.startAt) / 60))
        if occ.startAt > Date() {
            day = localDate(occ.startAt)
            start = occ.startAt
        } else {
            // a past event: keep its time of day, today
            day = CalDay.today()
            start = instantOf(day + "T" + wallIn(occ.startAt, nil).suffix(5), nil)
        }
        Task {
            if let a = try? await model.availability() { hours = a.hours; hoursKnown = a.timezone != nil }
        }
    }

    private func pick(_ d: String) {
        let t = wallIn(start, nil).suffix(5)
        day = d
        start = instantOf(d + "T" + t, nil)
    }

    private func setStart(_ s: Date) {
        start = s
        if localDate(s) != day { day = localDate(s) }
    }

    private func load() async {
        guard !day.isEmpty else { return }
        let from = instantOf(day, nil)
        let to = instantOf(addDays(day, 8), nil)
        do throws(APIError) {
            let r = try await model.freeBusy(people.map(\.id), from: from, to: to, exclude: occ.master.id)
            busy = Dictionary(r.users.map { ($0.userId, $0) }, uniquingKeysWith: { a, _ in a })
            error = nil
        } catch { self.error = bookingError(error) }
    }

    /// Moves the event to the chosen time, the wall times in its own zones like dragging does.
    private func use(_ scope: SeriesScope?) {
        let patch: Patch = ["start": .string(wallIn(start, occ.startTz)), "end": .string(wallIn(end, occ.endTz ?? occ.startTz))]
        model.editOcc(occ, patch, scope: scope ?? .this)
        dismiss()
    }
}
