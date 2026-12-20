import RemioCore
import SwiftUI
import UniformTypeIdentifiers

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
    @State private var query = ""
    /// The Mac's popover of a clicked event (MacKalPopover).
    @State private var popover: OccRef?
    @State private var notice: String?
    @State private var noticeTask: Task<Void, Never>?
    @State private var picking = false
    @State private var icsFile: IcsFile?
    @State private var dropTargeted = false

    struct NewEvent: Identifiable { let id = UUID(); let day: String; let minute: Int? }

    private var compact: Bool { sizeClass == .compact }
    /// iPhone has no week view: the day pages instead (IphoneKalDen).
    private var shownTab: CalTab { compact && tab == .week ? .day : tab }

    var body: some View {
        Group {
            if compact { stack } else { split }
        }
        .overlay(alignment: .bottom) { UndoBar() }
        .overlay(alignment: .top) { noticeView }
        .sheet(item: $newEvent) { n in
            EventEditView(mode: .new(day: n.day, minute: n.minute, calendarId: nil)).macSheet(width: 480, height: 640)
        }
        .sheet(item: $icsFile) { f in ImportIcsView(file: f).macSheet(width: 480, height: 560) }
        .fileImporter(isPresented: $picking, allowedContentTypes: IcsFile.types) { result in
            guard case .success(let url) = result else { return }
            open(url)
        }
        .onChange(of: model.cal.events.count) {
            // a deleted or moved event closes its detail
            if let s = selection, model.cal.find(id: s.id, rid: s.rid) == nil { selection = nil }
            if let p = popover, model.cal.find(id: p.id, rid: p.rid) == nil { popover = nil }
        }
        .onChange(of: model.eventToOpen) { openRequested() }
        .onAppear { openRequested() }
        .focusedSceneValue(\.calActions, actions)
        // a change of a series from dragging or the keyboard waits for this (D-103: the narrowest first)
        .confirmationDialog("This is a repeating event.", isPresented: Binding(get: { model.seriesAsk != nil }, set: { if !$0 { model.answerSeries(nil) } }),
                            titleVisibility: .visible, presenting: model.seriesAsk) { a in
            if a.delete {
                Button("Delete This Event Only", role: .destructive) { model.answerSeries(.this) }
                Button("Delete All Future Events", role: .destructive) { model.answerSeries(.following) }
                Button("Delete All Events", role: .destructive) { model.answerSeries(.all) }
            } else {
                Button("Save for This Event Only") { model.answerSeries(.this) }
                Button("Save for Future Events") { model.answerSeries(.following) }
                Button("Save for All Events") { model.answerSeries(.all) }
            }
            Button("Cancel", role: .cancel) { model.answerSeries(nil) }
        }
    }

    // MARK: what the views do

    private var handlers: CalHandlers {
        CalHandlers(
            pick: { o in
                #if os(macOS)
                popover = OccRef(o)
                #else
                selection = OccRef(o)
                #endif
            },
            details: { o in popover = nil; selection = OccRef(o) },
            openTask: { t in model.module = .tasks; model.taskToOpen = t.id },
            notice: { show($0) },
            selected: selection,
            popover: $popover)
    }

    private var actions: CalActions {
        CalActions(
            newEvent: model.cal.defaultCalendar == nil ? nil : { newEvent = NewEvent(day: day, minute: nil) },
            today: { day = CalDay.today() },
            step: { step(by: $0) },
            show: { t in tab = t },
            tab: shownTab,
            importIcs: { picking = true })
    }

    /// A short message at the top that goes by itself: a refused move, a file that is not a calendar.
    @ViewBuilder private var noticeView: some View {
        if let notice {
            Label(notice, systemImage: "exclamationmark.circle")
                .font(.callout)
                .padding(.horizontal, 14).padding(.vertical, 10)
                .background(.regularMaterial, in: .capsule)
                .padding(.top, 8)
                .transition(reduceMotion ? .opacity : .move(edge: .top).combined(with: .opacity))
                .accessibilityAddTraits(.isStaticText)
        }
    }

    private func show(_ text: String) {
        noticeTask?.cancel()
        withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) { notice = text }
        AccessibilityNotification.Announcement(text).post()
        noticeTask = Task {
            try? await Task.sleep(for: .seconds(3))
            guard !Task.isCancelled else { return }
            withAnimation(reduceMotion ? nil : .easeIn(duration: 0.2)) { notice = nil }
        }
    }

    /// A reminder tapped or a search result: the occurrence's day and its detail. A series without a recurrence
    /// opens its next occurrence from today.
    private func openRequested() {
        guard let target = model.eventToOpen else { return }
        model.eventToOpen = nil
        query = ""
        calendars = false
        var o = target.rid == nil ? nil : model.cal.find(id: target.id, rid: target.rid)
        if o == nil {
            let today = CalDay.today()
            let ahead = occurrences(model.cal, days: (0..<366).map { addDays(today, $0) }).filter { $0.master.id == target.id }
            o = ahead.first ?? model.cal.find(id: target.id, rid: nil)
        }
        guard let o else { show(String(localized: "The event is no longer in the calendar.")); return }
        day = daysOf(o).0
        if tab == .agenda && compact { tab = .day }
        popover = nil
        selection = OccRef(o)
    }

    private func open(_ url: URL) {
        guard let f = IcsFile.read(url) else { show(String(localized: "The file could not be read.")); return }
        icsFile = f
    }

    // MARK: iPhone

    private var stack: some View {
        NavigationStack {
            searchOr(content)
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
                .searchable(text: $query, placement: .toolbar, prompt: Text("Search Events"))
                .navigationDestination(item: $selection) { EventDetailView(ref: $0) }
                .sheet(isPresented: $calendars) {
                    NavigationStack {
                        List { CalendarsList(); InvitationsSection(); SchedulingSection(); TaskLayerSection() }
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
                InvitationsSection()
                SchedulingSection()
                TaskLayerSection()
            }
            .appSwitcher(title: nil)
            .navigationSplitViewColumnWidth(min: 240, ideal: 280, max: 340)
        } detail: {
            searchOr(content)
                .dropDestination(for: URL.self) { urls, _ in
                    guard let url = urls.first(where: { $0.pathExtension.lowercased() == "ics" }) else { return false }
                    open(url)
                    return true
                } isTargeted: { dropTargeted = $0 }
                .overlay {
                    if dropTargeted {
                        RoundedRectangle(cornerRadius: 12).strokeBorder(calendarColor, style: StrokeStyle(lineWidth: 2, dash: [6, 4]))
                            .overlay { Label("Drop to Import Events", systemImage: "square.and.arrow.down").padding(12).background(.regularMaterial, in: .capsule) }
                            .padding(8).allowsHitTesting(false)
                    }
                }
                .navigationTitle(Text(title))
                .toolbar { toolbar }
                .searchable(text: $query, placement: .toolbar, prompt: Text("Search Events"))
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
                CalAgendaView(day: day, selection: $selection, handlers: handlers)
            case .day:
                VStack(spacing: 0) {
                    if compact { weekStrip }
                    TimeGridView(days: [day], handlers: handlers, onNew: { newEvent = NewEvent(day: $0, minute: $1) })
                        .gesture(swipe { step(by: $0) })
                }
            case .week:
                TimeGridView(days: CalDay.week(day), handlers: handlers, onNew: { newEvent = NewEvent(day: $0, minute: $1) },
                             onDay: { day = $0; tab = .day })
                    .gesture(swipe { step(by: $0) })
            case .month:
                MonthGridView(month: day, handlers: handlers, onDay: { d in
                    day = d
                    if compact { tab = .day }
                }, compact: compact)
                .gesture(swipe { step(by: $0) })
            }
        }
    }

    /// The search results in place of the view while there is a query (D-095): upcoming first.
    @ViewBuilder private func searchOr(_ view: some View) -> some View {
        let q = query.trimmingCharacters(in: .whitespaces)
        if q.isEmpty { view } else { CalSearchResults(query: q) { hit in model.eventToOpen = EventTarget(id: hit.id, rid: nil) } }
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
                    .accessibilityLabel(Text("Previous"))
                Button("Today") { day = CalDay.today() }
                Button { step(by: 1) } label: { Image(systemName: "chevron.right") }
                    .accessibilityLabel(Text("Next"))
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
                .disabled(model.cal.defaultCalendar == nil)
        }
        ToolbarItem(placement: .trailingBar) {
            Menu {
                Button("Import a .ics File…", systemImage: "square.and.arrow.down") { picking = true }
            } label: { Image(systemName: "ellipsis.circle") }
            .accessibilityLabel(Text("More"))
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
