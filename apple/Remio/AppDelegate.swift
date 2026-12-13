import RemioCore
import UserNotifications
#if os(iOS)
import BackgroundTasks
import UIKit
#else
import AppKit
#endif

/// Owns the model so that work without a window (a notification action, a silent push, a background refresh) reaches the
/// same state as the screens. Silent push and refresh only wake a pull, the data always comes from the server (D-014).
final class AppDelegate: NSObject, UNUserNotificationCenterDelegate {
    static let refreshTask = "cz.remio.app.refresh"
    let model = AppModel()

    /// What every platform does at launch: notifications, their actions, and replanning when the clock or zone moves.
    private func launched(clockChanged: Notification.Name) {
        UNUserNotificationCenter.current().delegate = self
        model.reminders.registerCategories()
        let center = NotificationCenter.default
        for name in [Notification.Name.NSSystemTimeZoneDidChange, clockChanged] {
            center.addObserver(forName: name, object: nil, queue: .main) { _ in
                MainActor.assumeIsolated { self.model.scheduleReplan() } // a new zone moves floating times (D-009)
            }
        }
    }

    // MARK: notifications

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .list, .sound]
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        let info = response.notification.request.content.userInfo
        guard let taskId = info["task"] as? String, let key = info["key"] as? String else { return }
        let kind = ReminderKind(rawValue: info["kind"] as? String ?? "") ?? .due
        let at = info["at"] as? Int ?? 0
        let action = response.actionIdentifier
        await model.answerReminder(taskId: taskId, key: key, kind: kind, at: at, action: action)
    }
}

#if os(iOS)
extension AppDelegate: UIApplicationDelegate {
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        launched(clockChanged: UIApplication.significantTimeChangeNotification)
        BGTaskScheduler.shared.register(forTaskWithIdentifier: Self.refreshTask, using: nil) { task in
            Task { @MainActor in self.refresh(task) }
        }
        application.registerForRemoteNotifications()
        return true
    }

    // MARK: push

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        model.setPushToken(deviceToken.map { String(format: "%02x", $0) }.joined())
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: any Error) {
        // No push (no APNs entitlement in this build, or the simulator): background refresh and SSE keep the data fresh.
    }

    func application(_ application: UIApplication, didReceiveRemoteNotification userInfo: [AnyHashable: Any]) async -> UIBackgroundFetchResult {
        await model.backgroundSync()
        return .newData
    }

    // MARK: background refresh

    func scheduleRefresh() {
        let r = BGAppRefreshTaskRequest(identifier: Self.refreshTask)
        r.earliestBeginDate = Date(timeIntervalSinceNow: 30 * 60)
        try? BGTaskScheduler.shared.submit(r)
    }

    private func refresh(_ task: BGTask) {
        scheduleRefresh()
        let work = Task { await model.backgroundSync() }
        task.expirationHandler = { work.cancel() }
        Task {
            await work.value
            task.setTaskCompleted(success: !work.isCancelled)
        }
    }
}
#else
/// The Mac app: push wakes a pull like on iOS; there is no background refresh, the app syncs while it runs (SSE).
extension AppDelegate: NSApplicationDelegate {
    func applicationDidFinishLaunching(_ notification: Notification) {
        launched(clockChanged: .NSSystemClockDidChange)
        NSApplication.shared.registerForRemoteNotifications()
    }

    func application(_ application: NSApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        model.setPushToken(deviceToken.map { String(format: "%02x", $0) }.joined())
    }

    func application(_ application: NSApplication, didFailToRegisterForRemoteNotificationsWithError error: any Error) {
        // No push in this build (no APNs entitlement): SSE keeps the data fresh while the app runs.
    }

    func application(_ application: NSApplication, didReceiveRemoteNotification userInfo: [String: Any]) {
        Task { await model.backgroundSync() }
    }

    /// The app stays after its last window closes, as Reminders does; a click on the Dock icon opens a new one.
    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

    func scheduleRefresh() {}
}
#endif
