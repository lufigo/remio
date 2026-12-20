import RemioCore
import SwiftUI

/// The calendars (IphoneKalKalendare, the iPad and Mac sidebar): a tick shows or hides one for this user, the owner
/// edits and deletes (to the trash, with Undo, D-042).
struct CalendarsList: View {
    @Environment(AppModel.self) private var model
    @State private var editing: CalendarT?
    @State private var creating = false
    @State private var sharing: CalendarT?
    @State private var adding: CalAddKind?

    var body: some View {
        Section {
            ForEach(model.cal.calendars) { c in
                HStack(spacing: 12) {
                    Button { model.setHidden(c, !c.hidden) } label: {
                        Image(systemName: c.hidden ? "circle" : "checkmark.circle.fill")
                            .font(.title3).foregroundStyle(c.tint)
                            .frame(minWidth: 44, minHeight: 44)
                            .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Text(c.name))
                    .accessibilityValue(Text(c.hidden ? "Hidden" : "Shown"))
                    .accessibilityHint(Text("Shows or hides the calendar"))
                    VStack(alignment: .leading, spacing: 1) {
                        Text(c.name).lineLimit(1)
                        if c.shared || c.role != .owner {
                            Text(roleText(c)).font(.caption).foregroundStyle(.secondary)
                        }
                    }
                    Spacer(minLength: 0)
                    if let e = c.syncError {
                        Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.red)
                            .accessibilityLabel(Text("Sync failed: \(calSourceMessage(e))"))
                            .help(Text("Sync failed"))
                    }
                    if let k = CalKind(c.kind) {
                        Image(systemName: k.symbol).foregroundStyle(.secondary).accessibilityLabel(Text(k.label)).help(Text(k.label))
                    }
                    if c.shared { Image(systemName: "person.2").foregroundStyle(.secondary).accessibilityLabel(Text("Shared")) }
                }
                .contextMenu {
                    Button(c.role == .owner ? "Sharing and Settings…" : "Calendar Settings…", systemImage: c.role == .owner ? "person.badge.plus" : "gearshape") { sharing = c }
                    if c.role == .owner {
                        Button("Edit Calendar…", systemImage: "pencil") { editing = c }
                        Button("Delete Calendar", systemImage: "trash", role: .destructive) { model.deleteCalendar(c) }
                    }
                }
                .swipeActions(edge: .trailing) {
                    if c.role == .owner {
                        Button("Delete", systemImage: "trash", role: .destructive) { model.deleteCalendar(c) }
                        Button("Edit", systemImage: "pencil") { editing = c }.tint(.gray)
                    }
                    Button(c.role == .owner ? "Share" : "Settings", systemImage: c.role == .owner ? "person.badge.plus" : "gearshape") { sharing = c }.tint(.blue)
                }
            }
            Menu {
                Button("New Calendar", systemImage: "plus") { creating = true }
                Divider()
                Button("Subscribe to an Address…", systemImage: CalKind.subscription.symbol) { adding = .subscription }
                Button("Holidays…", systemImage: CalKind.holidays.symbol) { adding = .holidays }
                Button("Connect a CalDAV Account…", systemImage: CalKind.caldav.symbol) { adding = .caldav }
            } label: {
                Label("Add Calendar", systemImage: "plus").frame(minHeight: 44, alignment: .leading).contentShape(.rect)
            }
            .menuIndicator(.hidden)
        } header: {
            Text("Calendars")
        }
        .sheet(item: $editing) { c in CalendarEditSheet(calendar: c).macSheet(width: 380, height: 360) }
        .sheet(item: $sharing) { c in CalendarShareView(calendarId: c.id).macSheet(width: 460, height: 600) }
        .sheet(isPresented: $creating) { CalendarEditSheet(calendar: nil).macSheet(width: 380, height: 360) }
        .sheet(item: $adding) { k in
            CalAddView(kind: k) { id in
                // the new calendar's settings: where it comes from, how often it refreshes
                Task { try? await Task.sleep(for: .milliseconds(400)); sharing = model.cal.calMap[id] }
            }
            .macSheet(width: 460, height: 520)
        }
    }

    private func roleText(_ c: CalendarT) -> LocalizedStringResource {
        switch c.role {
        case .owner: "Shared by you"
        case .write: "Can edit"
        case .read: "View only"
        case .busy: "Busy times only"
        }
    }
}

/// Where a calendar's events come from, when not from remio itself (D-093, D-104).
enum CalKind {
    case subscription, holidays, caldav
    init?(_ kind: String) {
        switch kind {
        case "subscription": self = .subscription
        case "holidays": self = .holidays
        case "caldav": self = .caldav
        default: return nil
        }
    }
    var symbol: String {
        switch self {
        case .subscription: "dot.radiowaves.up.forward"
        case .holidays: "globe"
        case .caldav: "server.rack"
        }
    }
    var label: LocalizedStringResource {
        switch self {
        case .subscription: "Subscribed address"
        case .holidays: "Holidays"
        case .caldav: "CalDAV account"
        }
    }
}

/// Invitations still waiting for an answer (D-091), soonest first; one opens the event, where the answer is.
struct InvitationsSection: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        let pending = model.cal.pendingInvites
        if !pending.isEmpty {
            Section("Invitations") {
                ForEach(pending, id: \.invite.id) { p in
                    Button { model.eventToOpen = EventTarget(id: p.invite.eventId, rid: nil) } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(p.event.title.isEmpty ? String(localized: "New Event") : p.event.title).foregroundStyle(.primary).lineLimit(1)
                            Text(when(p.event)).font(.caption).foregroundStyle(.secondary)
                        }
                        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    .accessibilityHint(Text("Opens the event to answer"))
                }
            }
        }
    }

    private func when(_ e: EventT) -> String {
        guard !e.start.isEmpty else { return "" }
        if isAllDay(e.start) { return CalFormat.dayHeader(e.start) }
        return "\(CalFormat.dayHeader(String(e.start.prefix(10)))), \(CalFormat.time(instantOf(e.start, e.startTz)))"
    }
}

/// A new calendar or the owner's change of one: name and colour.
struct CalendarEditSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let calendar: CalendarT?
    @State private var name = ""
    @State private var color = ""

    var body: some View {
        NavigationStack {
            Form {
                TextField("Name", text: $name)
                Section("Color") {
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 4), spacing: 12) {
                        ForEach(calColors, id: \.self) { c in
                            Button { color = c } label: {
                                Circle().fill(Color(hex: c)).frame(width: 32, height: 32)
                                    .overlay { if c == color { Image(systemName: "checkmark").font(.footnote.weight(.bold)).foregroundStyle(.white) } }
                                    .frame(minWidth: 44, minHeight: 44)
                                    .contentShape(.rect)
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(Text(verbatim: c))
                            .accessibilityAddTraits(c == color ? .isSelected : [])
                        }
                    }
                    .padding(.vertical, 4)
                }
            }
            .navigationTitle(calendar == nil ? Text("New Calendar") : Text("Edit Calendar"))
            .titleMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(calendar == nil ? "Add" : "Done") {
                        if let calendar { model.updateCalendar(calendar, name: name, color: color) } else { model.createCalendar(name: name, color: color) }
                        dismiss()
                    }
                    .disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
            .onAppear {
                name = calendar?.name ?? ""
                color = calendar?.color ?? model.nextCalendarColor
            }
        }
    }
}
