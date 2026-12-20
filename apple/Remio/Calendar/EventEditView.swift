import RemioCore
import SwiftUI

/// A new event or a change of one (IphoneKalNova, IpadKalNova): title, place, time, repeat, calendar, alerts, travel
/// time, link and notes. A series asks which occurrences the change is for (D-101, D-103).
struct EventEditView: View {
    enum Mode {
        case new(day: String, minute: Int?, calendarId: String?)
        case edit(Occ)
    }

    struct Form: Equatable {
        var title = ""
        var location = ""
        var allDay = false
        var start = Date()
        var end = Date()
        var preset = EventRepeat.none
        var ruleEnd = RuleEnd.never
        var calendarId = ""
        var alarms: Set<Int> = []
        var travel = 0
        var url = ""
        var notes = ""
    }

    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let mode: Mode
    @State private var form = Form()
    @State private var original = Form()
    @State private var loaded = false
    @State private var alarmsTouched = false
    @State private var confirmDiscard = false
    @State private var askScope = false
    @FocusState private var titleFocused: Bool

    private var occ: Occ? { if case .edit(let o) = mode { o } else { nil } }
    private var isNew: Bool { occ == nil }
    private var dirty: Bool { form != original }
    private var writable: [CalendarT] { model.cal.writable }
    private var originalRule: String? { occ?.master.rrule }

    var body: some View {
        NavigationStack {
            SwiftUI.Form {
                Section {
                    TextField("Title", text: $form.title).focused($titleFocused)
                    TextField("Location or Video Call", text: $form.location)
                }
                Section {
                    Toggle("All-day", isOn: $form.allDay)
                    DatePicker("Starts", selection: startBinding, displayedComponents: form.allDay ? .date : [.date, .hourAndMinute])
                    DatePicker("Ends", selection: $form.end, in: form.start..., displayedComponents: form.allDay ? .date : [.date, .hourAndMinute])
                    if let tz = occ?.startTz, tz != TimeZone.current.identifier, !form.allDay {
                        Text("Times are shown in your time zone; the event keeps \(tz).").font(.footnote).foregroundStyle(.secondary)
                    }
                }
                Section {
                    Picker("Repeat", selection: $form.preset) {
                        ForEach(EventRepeat.allCases.filter { $0 != .custom || original.preset == .custom }, id: \.self) { p in
                            if p == .custom, let o = occ, let label = CalFormat.repeatLabel(o.master) { Text(label).tag(p) } else { Text(CalFormat.preset(p)).tag(p) }
                        }
                    }
                    if form.preset != .none {
                        Picker("End Repeat", selection: endKind) {
                            Text("Never").tag(0)
                            Text("On Date").tag(1)
                            Text("After").tag(2)
                        }
                        if case .until(let d) = form.ruleEnd {
                            DatePicker("End Date", selection: Binding(get: { CalDay.date(d) }, set: { form.ruleEnd = .until(localDate($0)) }),
                                       in: form.start..., displayedComponents: .date)
                        }
                        if case .count(let n) = form.ruleEnd {
                            Stepper(value: Binding(get: { n }, set: { form.ruleEnd = .count(max(1, $0)) }), in: 1...999) {
                                Text("\(n) times")
                            }
                        }
                    }
                }
                Section {
                    // an invited guest edits the organizer's event in place: it cannot move to a calendar of theirs
                    if occ.map(model.cal.isMember) ?? true {
                        Picker("Calendar", selection: $form.calendarId) {
                            ForEach(writable) { c in
                                HStack { CalDot(color: c.tint); Text(c.name) }.tag(c.id)
                            }
                        }
                    }
                    NavigationLink {
                        AlertPicker(selected: Binding(get: { form.alarms }, set: { form.alarms = $0; alarmsTouched = true }), allDay: form.allDay)
                    } label: {
                        LabeledContent {
                            Text(alertSummary).lineLimit(1)
                        } label: { Text("Alerts") }
                    }
                    if !form.allDay {
                        Picker("Travel Time", selection: $form.travel) {
                            Text("None").tag(0)
                            ForEach(travelTimes, id: \.self) { t in Text(CalFormat.duration(t)).tag(t) }
                        }
                    }
                }
                Section {
                    TextField("URL", text: $form.url).keyboard(.url).capitalization(.never).autocorrectionDisabled()
                    TextField("Notes", text: $form.notes, axis: .vertical).lineLimit(3...10)
                }
            }
            .navigationTitle(isNew ? Text("New Event") : Text("Edit Event"))
            .titleMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { if dirty { confirmDiscard = true } else { dismiss() } }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(isNew ? "Add" : "Done") { save() }
                        .disabled(form.title.trimmingCharacters(in: .whitespaces).isEmpty || form.calendarId.isEmpty)
                }
            }
            .interactiveDismissDisabled(dirty)
            .confirmationDialog("Discard your changes?", isPresented: $confirmDiscard, titleVisibility: .visible) {
                Button("Discard Changes", role: .destructive) { dismiss() }
                Button("Keep Editing", role: .cancel) {}
            }
            .confirmationDialog("This is a repeating event.", isPresented: $askScope, titleVisibility: .visible) {
                // D-103: the narrowest first; a new repeat rule is for the series, not one occurrence
                if form.preset == original.preset && form.ruleEnd == original.ruleEnd {
                    Button("Save for This Event Only") { apply(.this) }
                }
                Button("Save for Future Events") { apply(.following) }
                Button("Save for All Events") { apply(.all) }
                Button("Cancel", role: .cancel) {}
            }
            .onChange(of: form.allDay) { _, allDay in
                if !alarmsTouched, let c = model.cal.calMap[form.calendarId] { form.alarms = Set(allDay ? c.defaultAlarms.allDay : c.defaultAlarms.timed) }
                if !allDay, form.end <= form.start { form.end = form.start.addingTimeInterval(3600) }
            }
            .onChange(of: form.calendarId) { _, id in
                if isNew, !alarmsTouched, let c = model.cal.calMap[id] { form.alarms = Set(form.allDay ? c.defaultAlarms.allDay : c.defaultAlarms.timed) }
            }
            .onAppear(perform: load)
        }
    }

    /// The end moves with the start, keeping the length.
    private var startBinding: Binding<Date> {
        Binding { form.start } set: { new in
            form.end = form.end.addingTimeInterval(new.timeIntervalSince(form.start))
            form.start = new
        }
    }

    private var endKind: Binding<Int> {
        Binding {
            switch form.ruleEnd { case .never: 0; case .until: 1; case .count: 2 }
        } set: { k in
            switch k {
            case 1: form.ruleEnd = .until(localDate(form.start.addingTimeInterval(30 * 86_400)))
            case 2: form.ruleEnd = .count(10)
            default: form.ruleEnd = .never
            }
        }
    }

    private var alertSummary: String {
        let list = form.alarms.sorted(by: >)
        if list.isEmpty { return String(localized: "None") }
        return list.map { CalFormat.alarm($0, allDay: form.allDay) }.joined(separator: ", ")
    }

    private func load() {
        guard !loaded else { return }
        loaded = true
        var f = Form()
        switch mode {
        case .new(let day, let minute, let calendarId):
            let cal = calendarId.flatMap { model.cal.calMap[$0] }.flatMap { model.cal.canEdit($0.id) ? $0 : nil } ?? model.cal.defaultCalendar
            f.calendarId = cal?.id ?? ""
            let base = CalDay.date(day)
            let m = minute ?? nextHalfHour(day)
            f.start = base.addingTimeInterval(TimeInterval(m * 60))
            f.end = f.start.addingTimeInterval(3600)
            f.alarms = Set(cal?.defaultAlarms.timed ?? [])
            original = f
            form = f
            titleFocused = true
        case .edit(let o):
            f.title = o.ev.title
            f.location = o.ev.location ?? ""
            f.allDay = o.allDay
            if o.allDay {
                f.start = CalDay.date(o.start)
                f.end = CalDay.date(max(o.start, addDays(o.end, -1)))
            } else {
                f.start = o.startAt
                f.end = o.endAt
            }
            f.preset = rulePreset(o.master.rrule)
            f.ruleEnd = ruleEnd(o.master.rrule)
            f.calendarId = o.master.calendarId
            f.alarms = Set(model.cal.alarmsOf(o.master.id).compactMap(\.offsetMin))
            f.travel = o.ev.travelMin ?? 0
            f.url = o.ev.url ?? ""
            f.notes = o.ev.notes
            original = f
            form = f
        }
    }

    /// A new event on today starts at the next half hour, on another day at 9:00.
    private func nextHalfHour(_ day: String) -> Int {
        guard day == CalDay.today() else { return 9 * 60 }
        let c = Calendar.current.dateComponents([.hour, .minute], from: Date())
        return min(23 * 60, ((c.hour ?? 9) * 60 + (c.minute ?? 0) + 29) / 30 * 30)
    }

    // MARK: saving

    private var tz: String? {
        if let o = occ { return o.allDay ? TimeZone.current.identifier : o.startTz }
        return TimeZone.current.identifier
    }

    private func walls() -> (start: String, end: String) {
        if form.allDay {
            let s = localDate(form.start), e = localDate(max(form.start, form.end))
            return (s, addDays(e, 1))
        }
        let end = form.end > form.start ? form.end : form.start.addingTimeInterval(1800)
        return (wallIn(form.start, tz), wallIn(end, tz))
    }

    private func rule(start: String) -> String? {
        let base: String?
        switch form.preset {
        case .none: return nil
        case .custom: base = originalRule
        default: base = presetRule(form.preset, start: start, old: originalRule)
        }
        guard let base else { return nil }
        return withEnd(base, form.ruleEnd, start: start, startTz: form.allDay ? nil : tz)
    }

    private func text(_ s: String) -> JSONValue {
        let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? .null : .string(t)
    }

    private func save() {
        guard let o = occ else { return create() }
        if o.recurring && !patch(o).isEmpty { askScope = true } else { apply(.this) }
    }

    private func create() {
        let (s, e) = walls()
        var f = newEventFields(title: form.title.trimmingCharacters(in: .whitespacesAndNewlines), start: s, end: e, allDay: form.allDay)
        f["location"] = text(form.location)
        f["url"] = text(form.url)
        f["notes"] = .string(form.notes)
        if let r = rule(start: s) { f["rrule"] = .string(r) }
        if form.travel > 0, !form.allDay { f["travel_min"] = .number(Double(form.travel)) }
        model.createEvent(calendarId: form.calendarId, fields: f, alarms: form.alarms.sorted(by: >))
        dismiss()
    }

    /// Only what changed, so a series override keeps inheriting the rest (D-101).
    private func patch(_ o: Occ) -> Patch {
        var p: Patch = [:]
        let t = form.title.trimmingCharacters(in: .whitespacesAndNewlines)
        if t != original.title { p["title"] = .string(t) }
        if form.location != original.location { p["location"] = text(form.location) }
        if form.url != original.url { p["url"] = text(form.url) }
        if form.notes != original.notes { p["notes"] = .string(form.notes) }
        if form.travel != original.travel { p["travel_min"] = form.travel > 0 ? .number(Double(form.travel)) : .null }
        if form.allDay != original.allDay || form.start != original.start || form.end != original.end {
            let (s, e) = walls()
            p["start"] = .string(s); p["end"] = .string(e)
            if form.allDay != original.allDay {
                let zone: JSONValue = form.allDay ? .null : .string(TimeZone.current.identifier)
                p["start_tz"] = zone; p["end_tz"] = zone
                p["transparency"] = .string(form.allDay ? "free" : "busy")
            }
        }
        if form.preset != original.preset || form.ruleEnd != original.ruleEnd || p["start"] != nil && form.preset != .none && form.preset != .custom {
            let start = p["start"]?.string ?? o.master.start
            let r = rule(start: start)
            if r != o.master.rrule { p["rrule"] = r.map(JSONValue.string) ?? .null }
        }
        return p
    }

    private func apply(_ scope: SeriesScope) {
        guard let o = occ else { return }
        let p = patch(o)
        let alarmsChanged = form.alarms != original.alarms
        let moveTo = form.calendarId != original.calendarId ? form.calendarId : nil
        let alarms = form.alarms.sorted(by: >)
        let finish: @MainActor ([Edit], SeriesScope) -> Void = { edits, s in
            let target = followEdit(o, patch: p, edits: edits, scope: s).id
            if alarmsChanged { model.setAlarms(eventId: target, calendarId: o.master.calendarId, offsets: alarms) }
            if let moveTo { model.moveEvent(o, to: moveTo, pending: edits) }
        }
        if p.isEmpty { finish([], scope) } else { model.editOcc(o, p, scope: scope, then: finish) }
        dismiss()
    }
}

/// Alerts as a list of checkmarks: several at once (D-092).
private struct AlertPicker: View {
    @Binding var selected: Set<Int>
    let allDay: Bool

    var body: some View {
        List {
            Button { selected = [] } label: { row(Text("None"), on: selected.isEmpty) }
            ForEach(allDay ? allDayAlarms : timedAlarms, id: \.self) { a in
                Button {
                    if selected.contains(a) { selected.remove(a) } else { selected.insert(a) }
                } label: { row(Text(CalFormat.alarm(a, allDay: allDay)), on: selected.contains(a)) }
            }
            // an alert set elsewhere (the web, another app) stays listed so it can be removed
            ForEach(selected.filter { !(allDay ? allDayAlarms : timedAlarms).contains($0) }.sorted(by: >), id: \.self) { a in
                Button { selected.remove(a) } label: { row(Text(CalFormat.alarm(a, allDay: allDay)), on: true) }
            }
        }
        .navigationTitle(Text("Alerts"))
        .titleMode(.inline)
    }

    private func row(_ label: Text, on: Bool) -> some View {
        HStack {
            label.foregroundStyle(.primary)
            Spacer()
            if on { Image(systemName: "checkmark").foregroundStyle(calendarColor).fontWeight(.semibold) }
        }
        .contentShape(.rect)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}
