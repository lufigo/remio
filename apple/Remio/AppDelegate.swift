import BackgroundTasks
import RemioCore
import UIKit
import UserNotifications

/// Owns the model so that work without a window (a notification action, a silent push, a background refresh) reaches the
/// same state as the screens. Silent push and refresh only wake a pull, the data always comes from the server (D-014).
final class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    static let refreshTask = "cz.remio.app.refresh"
    let model = AppModel()

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        model.reminders.registerCategories()
        BGTaskScheduler.shared.register(forTaskWithIdentifier: Self.refreshTask, using: nil) { task in
            Task { @MainActor in self.refresh(task) }
        }
        let center = NotificationCenter.default
        for name in [Notification.Name.NSSystemTimeZoneDidChange, UIApplication.significantTimeChangeNotification] {
            center.addObserver(forName: name, object: nil, queue: .main) { _ in
                MainActor.assumeIsolated { self.model.scheduleReplan() } // a new zone moves floating times (D-009)
            }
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
