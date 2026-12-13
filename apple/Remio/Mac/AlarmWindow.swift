#if os(macOS)
import AppKit
import RemioCore
import SwiftUI

/// Urgent reminders on the Mac (MacAlarmNotif, design D, D-082): the notification and its 5 repeats come from
/// ReminderScheduler as on iOS; while remio runs, a banner shaped like a macOS notification comes too, with a sound,
/// until Complete or Snooze. Several due at once stack in one banner. The Mac has no AlarmKit, so a quit app only
/// notifies.
@MainActor
final class AlarmClock {
    static let shared = AlarmClock()
    var model: AppModel?
    private var timer: Task<Void, Never>?
    private var panel: NSPanel?
    private var sound: NSSound?
    private var soundStop: Task<Void, Never>?
    private let state = AlarmState()
    private var planned: [Reminder] = []
    /// Rung or answered, by key and time, so a re-plan does not ring the same alarm again.
    private var done: Set<String> = []

    /// How long after its time an alarm still rings when remio starts (its repeats run this long).
    static let window = Double(Reminders.urgentRepeats) * Reminders.urgentRepeatInterval

    private static func id(_ r: Reminder) -> String { "\(r.key)@\(Int(r.at.timeIntervalSince1970))" }

    /// Called after each re-plan: waits for the next urgent reminder due.
    func plan(_ planned: [Reminder], now: Date = Date()) {
        self.planned = planned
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

    /// The reminder was answered elsewhere (its notification, another device): it leaves the banner.
    func dismiss(taskId: String) {
        state.queue.removeAll { $0.taskId == taskId }
        if state.queue.isEmpty { stop() }
    }


    private func ring(_ r: Reminder) {
        guard let model else { return }
        done.insert(Self.id(r))
        state.queue.removeAll { $0.taskId == r.taskId }
        state.queue.append(r)
        let p = panel ?? make(model)
        panel = p
        place(p)
        p.orderFrontRegardless()
        if UserDefaults.standard.object(forKey: MacPrefs.alarmSound) as? Bool ?? true {
            if sound == nil {
                sound = NSSound(named: "Glass")
                sound?.loops = true
                sound?.play()
            }
            // Not forever: the notification repeats take over after the ring window of the latest alarm.
            soundStop?.cancel()
            soundStop = Task { [weak self] in
                try? await Task.sleep(for: .seconds(Self.window))
                guard !Task.isCancelled else { return }
                self?.silence()
            }
        }
        plan(planned) // the next one due, which may ring while this one still does
    }

    private func answer(_ r: Reminder, _ action: String, minutes: Int) {
        state.queue.removeAll { $0.taskId == r.taskId }
        if state.queue.isEmpty { stop() }
        guard let model else { return }
        Task {
            await model.answerReminder(taskId: r.taskId, key: r.key, kind: r.kind, at: Int(r.at.timeIntervalSince1970),
                                       action: action, snoozeMinutes: minutes)
        }
    }

    /// Minutes from now to tomorrow at the account's all-day time.
    func minutesToTomorrowMorning(now: Date = Date(), calendar: Calendar = .current) -> Int {
        let t: (hour: Int, minute: Int) = model?.allDayTime ?? (9, 0)
        let tomorrow = calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: now))!
        let at = calendar.date(bySettingHour: t.hour, minute: t.minute, second: 0, of: tomorrow)!
        return max(1, Int((at.timeIntervalSince(now) / 60).rounded(.up)))
    }

    private func silence() {
        sound?.stop()
        sound = nil
        soundStop?.cancel()
    }

    /// The close button, or nothing left: the banner goes, the notifications stay and repeat.
    private func stop() {
        silence()
        state.queue.removeAll()
        panel?.orderOut(nil)
    }

    private func place(_ p: NSPanel) {
        p.setContentSize(p.contentView!.fittingSize)
        if let screen = NSScreen.main?.visibleFrame {
            // Where macOS puts its own notifications: top right under the menu bar.
            p.setFrameOrigin(NSPoint(x: screen.maxX - p.frame.width - 10, y: screen.maxY - p.frame.height - 10))
        }
    }

    private func make(_ model: AppModel) -> NSPanel {
        // Borderless: no title bar band. It never becomes key, so typing in another app goes on; it answers to clicks.
        let p = NSPanel(contentRect: NSRect(x: 0, y: 0, width: AlarmView.width, height: 90),
                        styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        p.isOpaque = false
        p.backgroundColor = .clear
        p.hasShadow = true
        p.isMovableByWindowBackground = true
        p.level = .statusBar // over full-screen apps as well
        p.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        p.hidesOnDeactivate = false
        p.isReleasedWhenClosed = false
        let view = AlarmView(state: state,
                             answer: { [weak self] r, action, minutes in self?.answer(r, action, minutes: minutes) },
                             tomorrow: { [weak self] in self?.minutesToTomorrowMorning() ?? 12 * 60 },
                             close: { [weak self] in self?.stop() })
        p.contentView = NSHostingView(rootView: view.environment(model))
        return p
    }
}

/// The urgent reminders ringing now, the first one shown.
@MainActor @Observable
final class AlarmState {
    var queue: [Reminder] = []
}

/// Design D (MacAlarmNotif): shaped like a macOS alert notification. The app icon with an urgent badge, the title,
/// "Urgent reminder" and time, list and repeats left; Complete and a Snooze menu stacked on the right. One glass layer,
/// colour only on Complete, light or dark with the system.
struct AlarmView: View {
    static let width: CGFloat = 372
    @Environment(AppModel.self) private var model
    let state: AlarmState
    let answer: (Reminder, String, Int) -> Void
    let tomorrow: () -> Int
    let close: () -> Void
    @State private var hover = false

    var body: some View {
        if let r = state.queue.first {
            banner(r)
                .padding(8) // room for the close button and the shadow
                .onHover { hover = $0 }
        }
    }

    private func banner(_ r: Reminder) -> some View {
        let list = model.library.task(r.taskId).flatMap { model.library.list($0.listId) }
        let more = state.queue.count - 1
        return HStack(spacing: 0) {
            HStack(alignment: .top, spacing: 10) {
                icon
                VStack(alignment: .leading, spacing: 1) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(verbatim: r.title).font(.system(size: 13, weight: .bold)).lineLimit(2)
                        Spacer(minLength: 6)
                        TimelineView(.periodic(from: .now, by: 30)) { _ in
                            Text(r.at, format: .relative(presentation: .named, unitsStyle: .abbreviated))
                        }
                        .font(.caption).foregroundStyle(.secondary).lineLimit(1)
                    }
                    Group {
                        if more > 0 {
                            Text("Urgent reminder") + Text(verbatim: " · ") + Text("+\(more) more")
                        } else {
                            Text("Urgent reminder")
                        }
                    }
                    .font(.system(size: 13, weight: .semibold)).foregroundStyle(Smart.urgent.color)
                    TimelineView(.periodic(from: .now, by: 15)) { ctx in
                        detail(r, list: list?.name, now: ctx.date)
                    }
                    .font(.system(size: 13)).foregroundStyle(.secondary).lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(12)
            Divider()
            VStack(spacing: 0) {
                ActionButton(prominent: true) { answer(r, ReminderScheduler.completeAction, Reminders.snoozeMinutes) } label: {
                    Text("Complete Task")
                }
                Divider()
                Menu {
                    Button("In 5 Minutes") { answer(r, ReminderScheduler.snoozeAction, 5) }
                    Button("In 10 Minutes") { answer(r, ReminderScheduler.snoozeAction, 10) }
                    Button("In 30 Minutes") { answer(r, ReminderScheduler.snoozeAction, 30) }
                    Button("In an Hour") { answer(r, ReminderScheduler.snoozeAction, 60) }
                    Divider()
                    Button("Tomorrow Morning") { answer(r, ReminderScheduler.snoozeAction, tomorrow()) }
                } label: {
                    HStack(spacing: 3) {
                        Text("Snooze")
                        Image(systemName: "chevron.down").font(.system(size: 8, weight: .bold)).foregroundStyle(.secondary)
                    }
                    .font(.system(size: 13))
                }
                .menuStyle(.button)
                .buttonStyle(.plain)
                .menuIndicator(.hidden)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .contentShape(.rect)
                .modifier(HoverFill())
            }
            .frame(width: 96)
        }
        .frame(width: Self.width)
        .fixedSize(horizontal: false, vertical: true)
        .modifier(NotificationGlass())
        .overlay(alignment: .topLeading) {
            if hover {
                Button(action: close) {
                    Image(systemName: "xmark").font(.system(size: 9, weight: .bold))
                        .frame(width: 20, height: 20)
                        .background(.regularMaterial, in: .circle)
                        .overlay(Circle().strokeBorder(.separator, lineWidth: 0.5))
                        .shadow(color: .black.opacity(0.15), radius: 2, y: 1)
                }
                .buttonStyle(.plain)
                .offset(x: -7, y: -7)
                .help(Text("Close"))
                .accessibilityLabel(Text("Close"))
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text("Urgent reminder"))
    }

    /// The app icon with a red alarm badge, as a notification shows its app.
    private var icon: some View {
        Image(nsImage: NSApp.applicationIconImage)
            .resizable().frame(width: 38, height: 38)
            .overlay(alignment: .bottomTrailing) {
                Image(systemName: "alarm.fill")
                    .font(.system(size: 9, weight: .bold)).foregroundStyle(.white)
                    .frame(width: 19, height: 19)
                    .background(Smart.urgent.color, in: .circle)
                    .overlay(Circle().strokeBorder(.background, lineWidth: 2))
                    .offset(x: 5, y: 4)
                    .symbolEffect(.bounce, options: .repeat(.periodic(delay: 2)))
            }
            .accessibilityHidden(true)
    }

    /// "19:23 · Work · rings 4 more times"
    private func detail(_ r: Reminder, list: String?, now: Date) -> Text {
        let rung = Int(now.timeIntervalSince(r.at) / Reminders.urgentRepeatInterval) + 1
        let left = Reminders.urgentRepeats - min(Reminders.urgentRepeats, max(1, rung))
        var t = Text(r.at, format: .dateTime.hour().minute())
        if let list { t = t + Text(verbatim: " · " + list) }
        if left > 0 { t = t + Text(verbatim: " · ") + Text("rings \(left) more times") }
        return t
    }
}

/// A notification action: the whole half of the column, a fill on hover, no glass of its own.
private struct ActionButton<Label: View>: View {
    let prominent: Bool
    let action: () -> Void
    @ViewBuilder let label: () -> Label

    var body: some View {
        Button(action: action) {
            label()
                .font(.system(size: 13, weight: prominent ? .semibold : .regular))
                .foregroundStyle(prominent ? AnyShapeStyle(Smart.urgent.color) : AnyShapeStyle(.primary))
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .modifier(HoverFill())
    }
}

private struct HoverFill: ViewModifier {
    @State private var on = false

    func body(content: Content) -> some View {
        content
            .frame(minHeight: 34)
            .background(on ? AnyShapeStyle(.quaternary) : AnyShapeStyle(.clear))
            .onHover { on = $0 }
    }
}

/// One layer of regular Liquid Glass on macOS 26 (nothing glass inside it), a material before it.
private struct NotificationGlass: ViewModifier {
    func body(content: Content) -> some View {
        if #available(macOS 26, *) {
            content.glassEffect(.regular, in: .rect(cornerRadius: 22, style: .continuous))
        } else {
            content
                .background(.regularMaterial, in: .rect(cornerRadius: 22, style: .continuous))
                .clipShape(.rect(cornerRadius: 22, style: .continuous))
        }
    }
}
#endif
