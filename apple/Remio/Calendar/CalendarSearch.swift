import RemioCore
import SwiftUI

/// The calendar's search (IphoneKalHledani): events whose title, place or notes hold the words, upcoming first.
struct CalSearchResults: View {
    @Environment(AppModel.self) private var model
    let query: String
    let open: (EventHit) -> Void

    var body: some View {
        let hits = searchEvents(model.cal, query: query, today: CalDay.today())
        let today = CalDay.today()
        let ahead = hits.filter { String($0.start.prefix(10)) >= today }, past = hits.filter { String($0.start.prefix(10)) < today }
        List {
            if hits.isEmpty {
                ContentUnavailableView.search(text: query)
            }
            if !ahead.isEmpty { Section("Upcoming") { ForEach(ahead) { row($0) } } }
            if !past.isEmpty { Section("Past") { ForEach(past) { row($0) } } }
        }
        .listStyle(.plain)
    }

    private func row(_ h: EventHit) -> some View {
        Button { open(h) } label: {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                CalDot(color: model.cal.calMap[h.calendarId]?.tint ?? .gray, size: 9)
                VStack(alignment: .leading, spacing: 2) {
                    Text(h.title.isEmpty ? String(localized: "New Event") : h.title).lineLimit(2)
                    HStack(spacing: 6) {
                        Text(Self.when(h))
                        if h.recurring { Image(systemName: "repeat").accessibilityLabel(Text("Repeats")) }
                        Text(h.calendarName)
                    }
                    .font(.footnote).foregroundStyle(.secondary).lineLimit(1)
                    if !h.location.isEmpty {
                        Label(h.location, systemImage: "mappin.and.ellipse").font(.footnote).foregroundStyle(.secondary).lineLimit(1)
                    }
                }
                Spacer(minLength: 0)
            }
            .frame(minHeight: 44)
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
    }

    static func when(_ h: EventHit) -> String {
        let d = instantOf(h.start, h.startTz)
        return isAllDay(h.start) ? d.formatted(date: .abbreviated, time: .omitted) : d.formatted(date: .abbreviated, time: .shortened)
    }
}

/// Which lists' dated tasks show in the calendar (D-094): kept on this device only.
struct TaskLayerSection: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        if !model.library.lists.isEmpty {
            Section {
                ForEach(model.library.lists) { l in
                    let on = !model.calTasksOff.contains(l.id)
                    Button { model.toggleTaskLayer(l.id) } label: {
                        HStack(spacing: 12) {
                            Image(systemName: on ? "checkmark.square.fill" : "square")
                                .font(.title3).foregroundStyle(Color(hex: l.color))
                                .frame(minWidth: 44, minHeight: 44)
                            Text(l.name).lineLimit(1)
                            Spacer(minLength: 0)
                        }
                        .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Text("Tasks of the list \(l.name)"))
                    .accessibilityValue(Text(on ? "Shown" : "Hidden"))
                }
            } header: {
                Text("Tasks in the Calendar")
            }
        }
    }
}

/// What the Calendar menu and the keyboard act on, published by the calendar screen.
struct CalActions {
    var newEvent: (() -> Void)?
    var today: () -> Void
    var step: (Int) -> Void
    var show: (CalTab) -> Void
    var tab: CalTab
    var importIcs: () -> Void
}

extension FocusedValues {
    @Entry var calActions: CalActions?
}
