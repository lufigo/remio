#if os(macOS)
import RemioCore
import SwiftUI

/// The menu bar icon (MacLista, D-082): how many tasks are due today next to it; a click shows overdue and today's
/// tasks to tick off, quick entry, the main window and Quit.
struct MenuBarLabel: View {
    @Environment(AppModel.self) private var model
    @AppStorage(MacPrefs.menuBarCount) private var showCount = true

    var body: some View {
        let n = model.library.count(.today)
        HStack(spacing: 3) {
            Image(systemName: "checkmark.circle")
            if showCount && n > 0 { Text(n, format: .number).monospacedDigit() }
        }
        .accessibilityLabel(Text("remio, \(n) tasks today"))
    }
}

struct MenuBarContent: View {
    @Environment(AppModel.self) private var model
    @Environment(\.openWindow) private var openWindow
    @Environment(\.dismiss) private var dismiss

    private var today: String { model.library.today }
    private var tasks: [TaskItem] { model.library.tasks(in: .today) }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                dismiss()
                QuickEntry.shared.show()
            } label: {
                HStack {
                    Image(systemName: "plus.circle.fill").foregroundStyle(Color.accentColor)
                    Text("New Task…").foregroundStyle(.secondary)
                    Spacer()
                    if let key = HotKey.saved { Text(key.label).font(.caption).foregroundStyle(.tertiary) }
                }
                .padding(8).background(.quaternary, in: .rect(cornerRadius: 8))
            }
            .buttonStyle(.plain)
            .padding(10)

            let overdue = tasks.filter { $0.isOverdue(today: today) }
            let rest = tasks.filter { !$0.isOverdue(today: today) }
            if tasks.isEmpty {
                Text("Nothing for today").foregroundStyle(.secondary).frame(maxWidth: .infinity).padding(.vertical, 18)
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 2) {
                        if !overdue.isEmpty { group("Overdue", overdue, red: true) }
                        if !rest.isEmpty { group("Today", rest, red: false) }
                    }
                    .padding(.horizontal, 10)
                }
                .frame(maxHeight: 340)
            }

            Divider().padding(.top, 6)
            VStack(alignment: .leading, spacing: 0) {
                menuButton("Open remio", key: "0") {
                    dismiss()
                    NSApp.activate()
                    if let w = NSApp.windows.first(where: { $0.isVisible && $0.canBecomeMain && !($0 is NSPanel) }) {
                        w.makeKeyAndOrderFront(nil)
                    } else {
                        openWindow(value: WindowPlace())
                    }
                }
                SettingsLink { row("Settings…", key: ",") }.buttonStyle(.plain)
                menuButton("Quit remio", key: "q") { NSApp.terminate(nil) }
            }
            .padding(5)
        }
        .frame(width: 320)
    }

    private func group(_ title: LocalizedStringResource, _ items: [TaskItem], red: Bool) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).font(.caption.weight(.semibold)).foregroundStyle(red ? Color.red : .secondary)
                .padding(.top, 8).padding(.leading, 4)
            ForEach(items) { t in
                HStack(spacing: 8) {
                    Button { model.toggleDone(t) } label: {
                        Image(systemName: t.isDone ? "checkmark.circle.fill" : "circle")
                            .font(.title3).foregroundStyle(t.urgent ? Smart.urgent.color : .secondary)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Text(t.isDone ? "Mark as Not Completed" : "Mark as Completed"))
                    VStack(alignment: .leading, spacing: 1) {
                        Text(verbatim: t.title).lineLimit(1)
                        if let time = t.remindTime {
                            Text(verbatim: time).font(.caption).foregroundStyle(red ? Color.red : .secondary)
                        }
                    }
                    Spacer()
                    if let list = model.library.list(t.listId) {
                        Circle().fill(Color(hex: list.color)).frame(width: 7, height: 7).accessibilityHidden(true)
                    }
                }
                .padding(.vertical, 4).padding(.horizontal, 4)
            }
        }
    }

    private func menuButton(_ title: LocalizedStringResource, key: String, action: @escaping () -> Void) -> some View {
        Button(action: action) { row(title, key: key) }.buttonStyle(.plain)
    }

    private func row(_ title: LocalizedStringResource, key: String) -> some View {
        HStack {
            Text(title)
            Spacer()
            Text(verbatim: "⌘" + key.uppercased()).foregroundStyle(.tertiary)
        }
        .padding(.horizontal, 8).padding(.vertical, 5)
        .contentShape(.rect)
    }
}
#endif
