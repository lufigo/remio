import Foundation

public enum ReminderKind: String, Sendable { case due, early, event }

/// One reminder to schedule. `key` is stable per task and kind, so re-planning replaces rather than duplicates.
public struct Reminder: Hashable, Sendable {
    public var key: String
    public var taskId: String
    public var kind: ReminderKind
    public var at: Date
    public var urgent: Bool
    public var title: String
    /// An event's alarm (D-092): the event (master) id and the occurrence; `taskId` is empty then.
    public var eventId: String?
    public var recurrenceId: String?
    public var startsAt: Date?
    public var allDay = false
    /// Rings as an alarm (AlarmKit) or with repeats: an urgent task due, or an urgent event alarm (D-070, D-092).
    public var rings: Bool { urgent && kind != .early }
}

public enum Reminders {
    /// iOS keeps at most 64 pending local notifications per app (DESIGN.md).
    public static let slots = 64
    /// Without AlarmKit an urgent reminder rings again 5 times, 2 minutes apart, until confirmed (D-070).
    public static let urgentRepeats = 5
    public static let urgentRepeatInterval: TimeInterval = 120
    public static let snoozeMinutes = 10

    /// The nearest reminders from local data (D-006), the same rules as Android `planReminders`. The time is floating (D-009):
    /// the stored local date and time are read in the device's zone NOW. Overdue tasks are not announced again. A task assigned
    /// to someone else, or created by someone else when unassigned, notifies only that person (D-023).
    /// An urgent reminder that rang less than `ringing` ago stays in the plan, so its repeats or alarm are not cancelled
    /// by the next re-plan while the task is still open.
    public static func plan(_ tasks: [TaskItem], userId: String, now: Date, calendar: Calendar = .current,
                            allDayTime: (hour: Int, minute: Int) = (9, 0), horizon: TimeInterval = 14 * 86_400,
                            ringing: TimeInterval = Double(urgentRepeats) * urgentRepeatInterval + 60) -> [Reminder] {
        var out: [Reminder] = []
        for t in tasks where !t.isDone {
            if let owner = t.assigneeId ?? t.createdBy, owner != userId { continue }
            guard let ds = t.remindDate, let d = Day(ds) else { continue }
            var hm = allDayTime
            if let ts = t.remindTime {
                let p = ts.split(separator: ":").compactMap { Int($0) }
                guard p.count >= 2, (0...23).contains(p[0]), (0...59).contains(p[1]) else { continue }
                hm = (p[0], p[1])
            }
            // A time that does not exist (spring forward) moves to the next valid one.
            guard let due = calendar.date(from: DateComponents(year: d.year, month: d.month, day: d.day, hour: hm.hour, minute: hm.minute)) else { continue }
            if due > now || (t.urgent && due > now.addingTimeInterval(-ringing)) { out.append(Reminder(key: "\(t.id):due", taskId: t.id, kind: .due, at: due, urgent: t.urgent, title: t.title)) }
            if let off = t.earlyOffsetMin, off > 0 {
                let early = due.addingTimeInterval(-Double(off) * 60)
                if early > now { out.append(Reminder(key: "\(t.id):early", taskId: t.id, kind: .early, at: early, urgent: false, title: t.title)) }
            }
        }
        return out.filter { $0.at <= now.addingTimeInterval(horizon) }.sorted { ($0.at, $0.key) < ($1.at, $1.key) }
    }

    /// Keeps the nearest reminders that fit the notification slots; `cost` is how many notifications one reminder takes
    /// (an urgent one without AlarmKit takes 1 + repeats). A reminder that does not fit stops the window, so nothing later
    /// jumps ahead of it: re-planning after the next fire or sync moves the window on.
    public static func fit(_ reminders: [Reminder], slots: Int = Reminders.slots, cost: (Reminder) -> Int) -> [Reminder] {
        var used = 0
        var out: [Reminder] = []
        for r in reminders {
            let c = cost(r)
            if used + c > slots { break }
            used += c
            out.append(r)
        }
        return out
    }
}

extension Edits {
    /// Snooze moves the reminder to a later local date and time (floating); the task keeps its other fields.
    public static func snooze(_ t: TaskItem, minutes: Int = Reminders.snoozeMinutes, now: Date = Date(), calendar: Calendar = .current) -> Edit {
        let at = now.addingTimeInterval(Double(minutes) * 60)
        let c = calendar.dateComponents([.year, .month, .day, .hour, .minute], from: at)
        let day = Day(year: c.year!, month: c.month!, day: c.day!)!
        return set(t, ["remind_date": .string(day.description), "remind_time": .string(String(format: "%02d:%02d", c.hour!, c.minute!))])
    }
}
