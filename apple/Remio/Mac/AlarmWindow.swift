#if os(macOS)
import AppKit
import RemioCore
import SwiftUI

/// Urgent reminders on the Mac (MacAlarm, D-082): the notification and its 5 repeats come from ReminderScheduler as on
/// iOS; while remio runs, a window over everything with a sound comes too, until Complete or Snooze. The Mac has no
/// AlarmKit, so a quit app only notifies.
@MainActor
final class AlarmClock {
    static let shared = AlarmClock()
    var model: AppModel?
    private var timer: Task<Void, Never>?
    private var panel: NSPanel?
    private var sound: NSSound?
    private var ringing: Reminder?
    /// Rung or answered, by key and time, so a re-plan does not ring the same alarm again.
    private var done: Set<String> = []

    /// How long after its time an alarm still rings when remio starts (its repeats run this long).
    private static let window = Double(Reminders.urgentRepeats) * Reminders.urgentRepeatInterval

    private static func id(_ r: Reminder) -> String { "\(r.key)@\(Int(r.at.timeIntervalSince1970))" }

    /// Called after each re-plan: waits for the next urgent reminder due.
    func plan(_ planned: [Reminder], now: Date = Date()) {
        timer?.cancel()
        guard UserDefaults.standard.object(forKey: MacPrefs.alarmWindow) as? Bool ?? true else { return }
        let next = planned
            .filter { $0.urgent && $0.kind == .due && !done.contains(Self.id($0)) && $0.at > now.addingTimeInterval(-Self.window) }
            .min { $0.at < $1.at }
        guard let next else { return }
        timer = Task { [weak self] in
            let wait = next.at.timeIntervalSinceNow
            if wait > 0 { try? await Task.sleep(for: .seconds(wait)) }
            guard !Task.isCancelled else { return }
            self?.ring(next)
        }
    }

    /// The reminder was answered elsewhere (its notification, another device): the window goes.
    func dismiss(taskId: String) {
        guard ringing?.taskId == taskId else { return }
        stop()
    }

    private func ring(_ r: Reminder) {
        guard let model else { return }
        done.insert(Self.id(r))
        ringing = r
        let p = panel ?? make()
        panel = p
        p.contentView = NSHostingView(rootView: AlarmView(reminder: r) { [weak self] action in self?.answer(r, action) }.environment(model))
        p.setContentSize(p.contentView!.fittingSize)
        if let screen = NSScreen.main?.visibleFrame {
            p.setFrameOrigin(NSPoint(x: screen.maxX - p.frame.width - 20, y: screen.maxY - p.frame.height - 20))
        }
        p.orderFrontRegardless()
        if UserDefaults.standard.object(forKey: MacPrefs.alarmSound) as? Bool ?? true {
            sound = NSSound(named: "Glass")
            sound?.loops = true
            sound?.play()
            // Not forever: the notification repeats take over after the ring window.
            let s = sound
            Task { try? await Task.sleep(for: .seconds(Self.window)); s?.stop() }
        }
    }

    private func answer(_ r: Reminder, _ action: String) {
        stop()
        guard let model else { return }
        Task { await model.answerReminder(taskId: r.taskId, key: r.key, kind: r.kind, at: Int(r.at.timeIntervalSince1970), action: action) }
    }

    private func stop() {
        sound?.stop()
        sound = nil
        ringing = nil
        panel?.orderOut(nil)
    }

    private func make() -> NSPanel {
        let p = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 380, height: 160),
                        styleMask: [.titled, .fullSizeContentView, .nonactivatingPanel], backing: .buffered, defer: false)
        p.titleVisibility = .hidden
        p.titlebarAppearsTransparent = true
        p.isMovableByWindowBackground = true
        p.level = .statusBar // over full-screen apps as well
        p.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        p.hidesOnDeactivate = false
        p.isReleasedWhenClosed = false
        for b in [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton] { p.standardWindowButton(b)?.isHidden = true }
        return p
    }
}

struct AlarmView: View {
    @Environment(AppModel.self) private var model
    let reminder: Reminder
    let answer: (String) -> Void

    var body: some View {
        let list = model.library.task(reminder.taskId).flatMap { model.library.list($0.listId) }
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: "alarm.fill")
                    .font(.title2).foregroundStyle(.white)
                    .frame(width: 44, height: 44).background(Smart.urgent.color, in: .circle)
                    .symbolEffect(.bounce, options: .repeat(.periodic(delay: 1)))
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 3) {
                    Text("Urgent reminder").font(.caption.weight(.semibold)).foregroundStyle(Smart.urgent.color)
                    Text(verbatim: reminder.title).font(.headline).lineLimit(3)
                    HStack(spacing: 4) {
                        Text(reminder.at, format: .dateTime.hour().minute())
                        if let list { Text(verbatim: "· " + list.name) }
                    }
                    .font(.caption).foregroundStyle(.secondary)
                }
            }
            HStack {
                Button("Snooze 10 min") { answer(ReminderScheduler.snoozeAction) }
                    .keyboardShortcut(.cancelAction)
                Spacer()
                Button("Complete") { answer(ReminderScheduler.completeAction) }
                    .keyboardShortcut(.defaultAction)
            }
            .controlSize(.large)
        }
        .padding(18)
        .frame(width: 380)
        .accessibilityElement(children: .contain)
    }
}
#endif
