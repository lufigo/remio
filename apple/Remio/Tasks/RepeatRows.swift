import RemioCore
import SwiftUI

/// Repeat rows of the task detail: a preset, and for a set rule the custom interval, weekdays or day of the month, the
/// next occurrence mode and the end. Same choices as the web (`Repeat.svelte`); every change is written at once.
struct RepeatRows: View {
    @Environment(AppModel.self) private var model
    let task: TaskItem
    /// Custom stays open after choosing it even when the rule looks like a preset (every 1 week).
    @State private var customOpen = false

    private var rule: RepeatRule? { task.rule }
    private var today: String { model.library.today }

    private var preset: RepeatPreset {
        let p = RepeatRule.preset(of: rule, recurring: task.recurring)
        return customOpen && rule != nil ? .custom : p
    }

    var body: some View {
        Picker(selection: presetBinding) {
            ForEach(RepeatPreset.allCases, id: \.self) { Text(name($0)).tag($0) }
        } label: {
            Label("Repeat", systemImage: "repeat")
        }
        .onChange(of: task.id) { customOpen = false }

        if let rule {
            if preset == .custom { custom(rule) }
            Picker("Next Occurrence", selection: patch(\.completionMode, rule)) {
                Text("On Schedule").tag(false)
                Text("After Completion").tag(true)
            }
            Picker("End Repeat", selection: endKind(rule)) {
                Text("Never").tag(0)
                Text("On Date").tag(1)
                Text("After Count").tag(2)
            }
            switch rule.end {
            case .onDate(let d):
                DatePicker("End Date", selection: endDate(rule, d), in: (Day(task.remindDate ?? today)?.date() ?? .distantPast)..., displayedComponents: .date)
            case .count(let c):
                Stepper(value: endCount(rule), in: 1...9999) { Text("Occurrences: \(c)") }
            case .never:
                EmptyView()
            }
        } else if task.recurring {
            Text("This repeat rule comes from a newer version of remio and cannot be changed here.")
                .font(.footnote).foregroundStyle(.orange)
        }
    }

    @ViewBuilder private func custom(_ r: RepeatRule) -> some View {
        Stepper(value: patch(\.interval, r), in: 1...999) { Text(verbatim: DateText.rule(r)) }
        Picker("Unit", selection: patch(\.freq, r)) {
            Text("Days").tag("day")
            Text("Weeks").tag("week")
            Text("Months").tag("month")
            Text("Years").tag("year")
        }
        if r.freq == "week" {
            HStack(spacing: 6) {
                ForEach(1...7, id: \.self) { d in
                    let on = r.weekdays?.contains(d) == true
                    Button { toggle(d, r) } label: {
                        Text(verbatim: weekday(d, short: true))
                            .font(.subheadline.weight(.semibold))
                            .frame(maxWidth: .infinity, minHeight: 34)
                            .foregroundStyle(on ? Color.white : Color.primary)
                            .background(on ? Color.accentColor : Color(.tertiarySystemFill), in: .rect(cornerRadius: 9))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Text(verbatim: weekday(d, short: false)))
                    .accessibilityAddTraits(on ? .isSelected : [])
                }
            }
        }
        if r.freq == "month" {
            Stepper(value: monthday(r), in: 1...31) { Text("Day of the month: \(r.monthday ?? dayOfMonth)") }
        }
    }

    // MARK: writing

    private func save(_ r: RepeatRule?) { model.commit([Edits.setRepeat(task, r, today: today)]) }

    private var dayOfMonth: Int { Day(task.remindDate ?? today)?.day ?? 1 }

    private var presetBinding: Binding<RepeatPreset> {
        Binding { preset } set: { p in
            customOpen = p == .custom
            save(RepeatRule.from(p, current: rule, dayOfMonth: dayOfMonth))
        }
    }

    private func patch<V>(_ key: WritableKeyPath<RepeatRule, V>, _ r: RepeatRule) -> Binding<V> {
        Binding { r[keyPath: key] } set: { v in
            var n = r
            n[keyPath: key] = v
            if (key as AnyKeyPath) == \RepeatRule.freq, n.freq == "month", n.monthday == nil { n.monthday = dayOfMonth }
            save(n)
        }
    }

    private func monthday(_ r: RepeatRule) -> Binding<Int> {
        Binding { r.monthday ?? dayOfMonth } set: { var n = r; n.monthday = $0; save(n) }
    }

    private func toggle(_ d: Int, _ r: RepeatRule) {
        var set = Set(r.weekdays ?? [])
        if set.contains(d) { set.remove(d) } else { set.insert(d) }
        var n = r
        n.weekdays = set.sorted()
        save(n)
    }

    private func endKind(_ r: RepeatRule) -> Binding<Int> {
        Binding {
            switch r.end { case .never: 0; case .onDate: 1; case .count: 2 }
        } set: { k in
            var n = r
            n.end = k == 1 ? .onDate(task.remindDate ?? today) : k == 2 ? .count(5) : .never
            save(n)
        }
    }

    private func endDate(_ r: RepeatRule, _ d: String) -> Binding<Date> {
        Binding { Day(d)?.date() ?? Date() } set: { var n = r; n.end = .onDate(Day.today($0).description); save(n) }
    }

    private func endCount(_ r: RepeatRule) -> Binding<Int> {
        Binding { if case .count(let c) = r.end { c } else { 1 } } set: { var n = r; n.end = .count($0); save(n) }
    }

    // MARK: texts

    private func name(_ p: RepeatPreset) -> LocalizedStringResource {
        switch p {
        case .none: "Never"
        case .day: "Every day"
        case .week: "Every week"
        case .biweek: "Every 2 weeks"
        case .month: "Every month"
        case .year: "Every year"
        case .custom: "Custom"
        }
    }

    /// ISO weekday (1 = Monday) in the user's language.
    private func weekday(_ iso: Int, short: Bool) -> String {
        let f = DateFormatter()
        f.locale = .current
        let symbols = short ? f.veryShortStandaloneWeekdaySymbols! : f.standaloneWeekdaySymbols!
        return symbols[iso % 7]
    }
}
