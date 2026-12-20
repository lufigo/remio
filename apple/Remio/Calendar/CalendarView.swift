import RemioCore
import SwiftUI

/// The calendar module (D-089, D-099). iPhone: agenda, day and month in one stack, the event pushed over it
/// (IphoneKalAgenda, IphoneKalDen). iPad and Mac: the mini month and calendars beside week, day, month or agenda, the
/// event in an inspector (IpadKalTyden, MacKalTyden).
struct CalendarView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @SceneStorage("cal.tab") private var tab = CalTab.week
    @State private var day = CalDay.today()
    @State private var selection: OccRef?
    @State private var newEvent: NewEvent?
    @State private var calendars = false
    @State private var columns = NavigationSplitViewVisibility.all

    struct NewEvent: Identifiable { let id = UUID(); let day: String; let minute: Int? }

    private var compact: Bool { sizeClass == .compact }
    /// iPhone has no week view: the day pages instead (IphoneKalDen).
    private var shownTab: CalTab { compact && tab == .week ? .day : tab }

    var body: some View {
        Group {
            if compact { stack } else { split }
        }
        .overlay(alignment: .bottom) { UndoBar() }
        .sheet(item: $newEvent) { n in
            EventEditView(mode: .new(day: n.day, minute: n.minute, calendarId: nil)).macSheet(width: 480, height: 640)
        }
        .onChange(of: model.cal.events.count) {
            // a deleted or moved event closes its detail
            if let s = selection, findOcc(model.cal.events, cals: model.cal.calMap, id: s.id, rid: s.rid) == nil { selection = nil }
        }
    }

    // MARK: iPhone

    private var stack: some View {
        NavigationStack {
            content
                .safeAreaInset(edge: .top, spacing: 0) {
                    Picker("View", selection: $tab) {
                        ForEach([CalTab.agenda, .day, .month]) { Text($0.title).tag($0) }
                    }
                    .pickerStyle(.segmented)
                    .padding(.horizontal).padding(.vertical, 8)
                    .background(.bar)
                }
                .appSwitcher(title: nil)
                .navigationTitle(Text(title))
                .titleMode(.inline)
                .toolbar { toolbar }
                .navigationDestination(item: $selection) { EventDetailView(ref: $0) }
                .sheet(isPresented: $calendars) {
                    NavigationStack {
                        List { CalendarsList() }
                            .groupedList()
                            .navigationTitle(Text("Calendars"))
                            .titleMode(.inline)
                            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { calendars = false } } }
                    }
                    .presentationDetents([.medium, .large])
                }
        }
    }

    // MARK: iPad and Mac

    private var split: some View {
        NavigationSplitView(columnVisibility: $columns) {
            List {
                Section { MiniMonth(day: $day).padding(.vertical, 4) }
                CalendarsList()
            }
            .appSwitcher(title: nil)
            .navigationSplitViewColumnWidth(min: 240, ideal: 280, max: 340)
        } detail: {
            content
                .navigationTitle(Text(title))
                .toolbar { toolbar }
                .inspector(isPresented: Binding(get: { selection != nil }, set: { if !$0 { selection = nil } })) {
                    if let s = selection {
                        NavigationStack { EventDetailView(ref: s) { selection = nil } }
                            .inspectorColumnWidth(min: 300, ideal: 340, max: 420)
                    }
                }
        }
    }

    // MARK: shared

    @ViewBuilder private var content: some View {
        if model.cal.calendars.isEmpty {
            ContentUnavailableView("No Calendars", systemImage: "calendar",
                                   description: Text("Calendars appear here after the first sync."))
        } else {
            switch shownTab {
            case .agenda:
                CalAgendaView(day: day, selection: $selection)
            case .day:
                VStack(spacing: 0) {
                    if compact { weekStrip }
                    TimeGridView(days: [day], selection: $selection, onNew: { newEvent = NewEvent(day: $0, minute: $1) })
                        .gesture(swipe { step(by: $0) })
                }
            case .week:
                TimeGridView(days: CalDay.week(day), selection: $selection, onNew: { newEvent = NewEvent(day: $0, minute: $1) },
                             onDay: { day = $0; tab = .day })
                    .gesture(swipe { step(by: $0) })
            case .month:
                MonthGridView(month: day, selection: $selection, onDay: { d in
                    day = d
                    if compact { tab = .day }
                }, compact: compact)
                .gesture(swipe { step(by: $0) })
            }
        }
    }

    /// iPhone's week above the day (IphoneKalDen): a tap picks the day.
    private var weekStrip: some View {
        HStack(spacing: 0) {
            ForEach(CalDay.week(day), id: \.self) { d in
                let sel = d == day, today = d == CalDay.today()
                Button { day = d } label: {
                    VStack(spacing: 2) {
                        Text(CalFormat.weekday(d)).font(.caption2).foregroundStyle(.secondary)
                        Text(CalFormat.dayNumber(d)).font(.callout.weight(sel || today ? .semibold : .regular).monospacedDigit())
                            .foregroundStyle(sel ? Color.white : today ? calendarColor : .primary)
                            .frame(width: 32, height: 32)
                            .background(sel ? (today ? calendarColor : Color.primary) : .clear, in: .circle)
                    }
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(Text(CalFormat.dayHeader(d)))
                .accessibilityAddTraits(sel ? .isSelected : [])
            }
        }
        .padding(.horizontal, 8).padding(.bottom, 4)
    }

    private var title: String {
        switch shownTab {
        case .agenda, .month: CalFormat.month(day)
        case .day: compact ? CalFormat.month(day) : CalFormat.dayHeader(day)
        case .week: CalFormat.month(CalDay.week(day)[0])
        }
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        if !compact {
            ToolbarItem(placement: .principal) {
                Picker("View", selection: $tab) {
                    ForEach(CalTab.allCases) { Text($0.title).tag($0) }
                }
                .pickerStyle(.segmented)
                .fixedSize()
            }
            ToolbarItemGroup(placement: .trailingBar) {
                Button { step(by: -1) } label: { Image(systemName: "chevron.left") }
                    .accessibilityLabel(Text("Previous")).keyboardShortcut(.leftArrow, modifiers: .command)
                Button("Today") { day = CalDay.today() }.keyboardShortcut("t", modifiers: .command)
                Button { step(by: 1) } label: { Image(systemName: "chevron.right") }
                    .accessibilityLabel(Text("Next")).keyboardShortcut(.rightArrow, modifiers: .command)
            }
        } else {
            ToolbarItem(placement: .trailingBar) {
                Button("Today") { day = CalDay.today() }
            }
            ToolbarItem(placement: .trailingBar) {
                Button { calendars = true } label: { Image(systemName: "calendar") }.accessibilityLabel(Text("Calendars"))
            }
        }
        ToolbarItem(placement: .trailingBar) {
            Button { newEvent = NewEvent(day: day, minute: nil) } label: { Image(systemName: "plus") }
                .accessibilityLabel(Text("New Event"))
                .keyboardShortcut("n", modifiers: .command)
                .disabled(model.cal.defaultCalendar == nil)
        }
    }

    /// Back or ahead by one unit of the view: a day, a week or a month (without animation from the keyboard, D-102).
    private func step(by n: Int) {
        switch shownTab {
        case .agenda, .day: day = addDays(day, n)
        case .week: day = addDays(day, 7 * n)
        case .month: day = CalDay.addMonths(day, n)
        }
    }

    /// A horizontal swipe pages the view; vertical scrolling stays with the grid.
    private func swipe(_ go: @escaping (Int) -> Void) -> some Gesture {
        DragGesture(minimumDistance: 30).onEnded { v in
            guard abs(v.translation.width) > 80, abs(v.translation.width) > abs(v.translation.height) * 2 else { return }
            if reduceMotion { go(v.translation.width < 0 ? 1 : -1) } else {
                withAnimation(.spring(duration: 0.3, bounce: 0.1)) { go(v.translation.width < 0 ? 1 : -1) }
            }
        }
    }
}
