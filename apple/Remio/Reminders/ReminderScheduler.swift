import CryptoKit
import Foundation
import RemioCore
import SwiftUI
import UserNotifications
#if canImport(AlarmKit)
import AlarmKit
#endif

/// Keeps local notifications (and on iOS 26.1+ AlarmKit alarms for urgent tasks, D-070) in step with the plan from local data.
/// Applying a plan only changes what differs, so re-planning after every change is cheap.
@MainActor
final class ReminderScheduler {
    static let category = "remio.reminder"
    static let urgentCategory = "remio.reminder.urgent"
    /// An event's alarm: opening it shows the event, there is nothing to complete (D-092).
    static let eventCategory = "remio.event"
    static let completeAction = "remio.complete"
    static let snoozeAction = "remio.snooze"
    private static let prefix = "remio."

    private let center = UNUserNotificationCenter.current()
    private let defaults = UserDefaults.standard
    private enum Keys {
        static let acknowledged = "reminders.acknowledged"
        static let alarms = "reminders.alarms"
    }

    func registerCategories() {
        let complete = UNNotificationAction(identifier: Self.completeAction, title: String(localized: "Complete"), options: [],
                                            icon: UNNotificationActionIcon(systemImageName: "checkmark.circle"))
        let snooze = UNNotificationAction(identifier: Self.snoozeAction, title: String(localized: "Snooze 10 min"), options: [],
                                          icon: UNNotificationActionIcon(systemImageName: "clock"))
        center.setNotificationCategories([
            UNNotificationCategory(identifier: Self.category, actions: [complete, snooze], intentIdentifiers: []),
            UNNotificationCategory(identifier: Self.urgentCategory, actions: [complete, snooze], intentIdentifiers: []),
            UNNotificationCategory(identifier: Self.eventCategory, actions: [], intentIdentifiers: []),
        ])
    }

    /// Asks once, when there is first something to remind of, so the prompt comes with a reason.
    private func authorized(asking: Bool) async -> Bool {
        let settings = await center.notificationSettings()
        if settings.authorizationStatus == .notDetermined && asking {
            return (try? await center.requestAuthorization(options: [.alert, .sound, .badge])) ?? false
        }
        #if os(iOS)
        return [.authorized, .provisional, .ephemeral].contains(settings.authorizationStatus)
        #else
        return [.authorized, .provisional].contains(settings.authorizationStatus)
        #endif
    }

    func apply(_ planned: [Reminder], now: Date = Date()) async {
        let useAlarms = await alarmsReady(asking: planned.contains(where: \.urgent))
        let canNotify = await authorized(asking: !planned.isEmpty)
        let acknowledged = pruneAcknowledged(now)
        let kept = Reminders.fit(planned) { r in
            if r.rings && useAlarms { return 0 }
            return r.rings ? 1 + Reminders.urgentRepeats : 1
        }

        // Desired notification requests by id, with a signature that changes when the content or time changes.
        var desired: [String: (sig: String, request: () -> UNNotificationRequest)] = [:]
        var alarms: [Reminder] = []
        for r in kept {
            if r.rings && useAlarms { alarms.append(r); continue }
            let sig = "\(Int(r.at.timeIntervalSince1970))|\(r.urgent)|\(r.title)|\(Int(r.startsAt?.timeIntervalSince1970 ?? 0))"
            if r.at > now { desired[Self.prefix + r.key] = (sig, { self.request(r, id: Self.prefix + r.key, at: r.at, sig: sig) }) }
            guard r.rings, acknowledged[r.key] != Int(r.at.timeIntervalSince1970) else { continue }
            for i in 1...Reminders.urgentRepeats {
                let at = r.at.addingTimeInterval(Double(i) * Reminders.urgentRepeatInterval)
                let id = "\(Self.prefix)\(r.key).\(i)"
                if at > now { desired[id] = (sig, { self.request(r, id: id, at: at, sig: sig) }) }
            }
        }
        if !canNotify { desired = [:] }

        let pending = await center.pendingNotificationRequests().filter { $0.identifier.hasPrefix(Self.prefix) }
        var current: [String: String] = [:]
        for p in pending { current[p.identifier] = p.content.userInfo["sig"] as? String ?? "" }
        let stale = current.filter { desired[$0.key]?.sig != $0.value }.map(\.key)
        if !stale.isEmpty { center.removePendingNotificationRequests(withIdentifiers: stale) }
        for (id, d) in desired where current[id] != d.sig {
            try? await center.add(d.request())
        }
        await applyAlarms(alarms, enabled: useAlarms)
    }

    private func request(_ r: Reminder, id: String, at: Date, sig: String) -> UNNotificationRequest {
        let content = UNMutableNotificationContent()
        content.sound = .default
        content.interruptionLevel = r.urgent ? .timeSensitive : .active
        if let eventId = r.eventId {
            content.title = r.title.isEmpty ? String(localized: "New Event") : r.title
            content.body = Self.eventBody(r)
            content.categoryIdentifier = Self.eventCategory
            content.threadIdentifier = eventId
            content.userInfo = ["event": eventId, "rid": r.recurrenceId ?? "", "key": r.key, "kind": r.kind.rawValue,
                                "at": Int(r.at.timeIntervalSince1970), "sig": sig]
        } else {
            content.title = r.title.isEmpty ? String(localized: "Reminder") : r.title
            content.body = r.kind == .early ? String(localized: "Early reminder") : (r.urgent ? String(localized: "Urgent reminder") : String(localized: "Reminder"))
            content.categoryIdentifier = r.urgent ? Self.urgentCategory : Self.category
            content.threadIdentifier = r.taskId
            content.userInfo = ["task": r.taskId, "key": r.key, "kind": r.kind.rawValue, "at": Int(r.at.timeIntervalSince1970), "sig": sig]
        }
        // Components without a time zone: the trigger follows the device's zone, like the floating time it came from (D-009).
        let comps = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .second], from: at)
        return UNNotificationRequest(identifier: id, content: content, trigger: UNCalendarNotificationTrigger(dateMatching: comps, repeats: false))
    }

    /// "Today, 9:00" or "Tomorrow, all-day": when the event starts, as the region writes it.
    static func eventBody(_ r: Reminder) -> String {
        guard let start = r.startsAt else { return String(localized: "Event") }
        let cal = Calendar.current
        let day = cal.isDateInToday(start) ? String(localized: "Today") : cal.isDateInTomorrow(start) ? String(localized: "Tomorrow")
            : start.formatted(.dateTime.weekday(.wide).day().month(.wide))
        if r.allDay { return String(localized: "\(day), all-day") }
        return "\(day), \(start.formatted(date: .omitted, time: .shortened))"
    }

    /// The user answered a reminder (opened it, completed or snoozed it): the rest of its repeats stop.
    func acknowledge(key: String, at: Int) {
        var a = defaults.dictionary(forKey: Keys.acknowledged) as? [String: Int] ?? [:]
        a[key] = at
        defaults.set(a, forKey: Keys.acknowledged)
        let ids = (1...Reminders.urgentRepeats).map { "\(Self.prefix)\(key).\($0)" }
        center.removePendingNotificationRequests(withIdentifiers: ids)
        center.removeDeliveredNotifications(withIdentifiers: ids + [Self.prefix + key])
    }

    private func pruneAcknowledged(_ now: Date) -> [String: Int] {
        let limit = Int(now.timeIntervalSince1970) - 86_400
        let a = (defaults.dictionary(forKey: Keys.acknowledged) as? [String: Int] ?? [:]).filter { $0.value > limit }
        defaults.set(a, forKey: Keys.acknowledged)
        return a
    }

    /// Signed out on purpose: nothing of that account may ring.
    func clear() async {
        let ids = await center.pendingNotificationRequests().map(\.identifier).filter { $0.hasPrefix(Self.prefix) }
        center.removePendingNotificationRequests(withIdentifiers: ids)
        center.removeAllDeliveredNotifications()
        defaults.removeObject(forKey: Keys.acknowledged)
        await applyAlarms([], enabled: true)
    }

    // MARK: AlarmKit (iOS 26.1+)

    private func alarmsReady(asking: Bool) async -> Bool {
        #if canImport(AlarmKit)
        if #available(iOS 26.1, *) {
            switch AlarmManager.shared.authorizationState {
            case .authorized: return true
            case .notDetermined: return asking ? ((try? await AlarmManager.shared.requestAuthorization()) == .authorized) : false
            default: return false
            }
        }
        #endif
        return false
    }

    /// Alarm id from the reminder key, so the same reminder always maps to the same alarm.
    private static func alarmId(_ key: String) -> UUID {
        var b = Array(SHA256.hash(data: Data(key.utf8)).prefix(16))
        b[6] = (b[6] & 0x0f) | 0x50 // name-based UUID shape
        b[8] = (b[8] & 0x3f) | 0x80
        return UUID(uuid: (b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15]))
    }

    private func applyAlarms(_ wanted: [Reminder], enabled: Bool) async {
        #if canImport(AlarmKit)
        guard #available(iOS 26.1, *), enabled else { return }
        let manager = AlarmManager.shared
        var stored = defaults.dictionary(forKey: Keys.alarms) as? [String: Int] ?? [:] // alarm id -> fire time
        let want = Dictionary(wanted.map { (Self.alarmId($0.key).uuidString, $0) }, uniquingKeysWith: { a, _ in a })
        let existing = Set(((try? manager.alarms) ?? []).map(\.id.uuidString))
        for id in existing.union(stored.keys) {
            let w = want[id]
            if w == nil || stored[id] != Int(w!.at.timeIntervalSince1970) {
                if let uuid = UUID(uuidString: id) { try? manager.cancel(id: uuid) }
                stored[id] = nil
            }
        }
        for (id, r) in want where stored[id] == nil && r.at > Date() {
            let alert = AlarmPresentation.Alert(title: "\(r.title)")
            let attributes = AlarmAttributes<ReminderAlarm>(presentation: AlarmPresentation(alert: alert), metadata: ReminderAlarm(),
                                                           tintColor: Smart.urgent.color)
            let config = AlarmManager.AlarmConfiguration<ReminderAlarm>.alarm(schedule: .fixed(r.at), attributes: attributes, sound: .default)
            if (try? await manager.schedule(id: UUID(uuidString: id)!, configuration: config)) != nil {
                stored[id] = Int(r.at.timeIntervalSince1970)
            }
        }
        defaults.set(stored, forKey: Keys.alarms)
        #endif
    }
}

#if canImport(AlarmKit)
@available(iOS 26.1, *)
nonisolated struct ReminderAlarm: AlarmMetadata {}
#endif
