import RemioCore
import SwiftUI

// The calendar's views (artifact IphoneKalAgenda, IphoneKalDen, IpadKalTyden, IpadKalMesic, MacKalTyden, MacKalMesic):
// an agenda, a time grid of one day or a week, a month. Times are in the device's zone, floating ones as written.
// Dated tasks show as a layer (D-094); events and tasks move by dragging (D-094, D-102).

/// What the views do when something is picked or moved; the calendar screen decides how (inspector, popover, sheet).
struct CalHandlers {
    /// An event clicked or tapped: its detail (iPhone, iPad), its popover (Mac).
    var pick: (Occ) -> Void
    /// The full detail (Mac: a double click or Show Details in the popover).
    var details: (Occ) -> Void
    var openTask: (TaskItem) -> Void
    /// A short message: a move refused, a calendar that is view only.
    var notice: (String) -> Void
    /// The event whose detail or popover is open, for its highlight.
    var selected: OccRef?
    var popover: Binding<OccRef?>
}

private extension TaskOcc {
    var tint: Color { Color(hex: color) }
}

/// A drag payload between days (month and all-day lane): an occurrence or a task.
enum CalDrag {
    static func event(_ o: Occ) -> String { "remio-event|\(o.master.id)|\(o.recurrenceId ?? "")" }
    static func task(_ t: TaskItem) -> String { "remio-task|\(t.id)" }
}

extension AppModel {
    /// A drop on a day (month, all-day lane): an event moves by whole days keeping its time, a task gets the date and
    /// keeps its time. Refused ones say why.
    func drop(_ payload: String, on day: String, notice: (String) -> Void) -> Bool {
        let p = payload.split(separator: "|", omittingEmptySubsequences: false).map(String.init)
        if p.count == 2, p[0] == "remio-task", let t = library.task(p[1]) {
            moveTask(t, date: day, time: nil, keepTime: true)
            return true
        }
        guard p.count == 3, p[0] == "remio-event",
              let o = cal.find(id: p[1], rid: p[2].isEmpty ? nil : p[2]) else { return false }
        guard canDrag(o, cal: cal) else { notice(String(localized: "You can’t change events in this calendar.")); return false }
        guard let patch = movePatch(o, days: daysBetween(daysOf(o).0, day), minutes: 0) else { return false }
        editOcc(o, patch)
        return true
    }
}

// MARK: agenda

/// The days ahead that have something on them, from `day` on, tasks among them (D-094).
struct CalAgendaView: View {
    @Environment(AppModel.self) private var model
    let day: String
    @Binding var selection: OccRef?
    let handlers: CalHandlers

    private var days: [String] { (0..<90).map { addDays(day, $0) } }

    var body: some View {
        let ds = days
        let map = byDay(occurrences(model.cal, days: ds), days: ds)
        let tasks = Dictionary(grouping: model.taskLayer(from: ds[0], to: addDays(ds[0], ds.count)), by: \.date)
        let shown = ds.filter { map[$0]?.isEmpty == false || tasks[$0]?.isEmpty == false }
        List(selection: $selection) {
            if shown.isEmpty {
                ContentUnavailableView("No Events", systemImage: "calendar", description: Text("Nothing in the next 90 days."))
                    .listRowSeparator(.hidden)
            }
            ForEach(shown, id: \.self) { d in
                Section {
                    ForEach(map[d] ?? []) { o in
                        AgendaRow(o: o, day: d).tag(OccRef(o))
                    }
                    ForEach(tasks[d] ?? []) { t in
                        TaskAgendaRow(t: t, open: { handlers.openTask(t.task) })
                    }
                } header: {
                    Text(d == CalDay.today() ? String(localized: "Today – \(CalFormat.dayHeader(d))") : CalFormat.dayHeader(d))
                }
            }
        }
        .listStyle(.plain)
    }
}

private struct AgendaRow: View {
    let o: Occ
    let day: String

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            VStack(alignment: .trailing, spacing: 2) {
                if o.allDay || daysOf(o).0 != day {
                    Text("all-day").font(.footnote).foregroundStyle(.secondary)
                } else {
                    Text(CalFormat.time(o.startAt)).font(.footnote.monospacedDigit())
                    Text(CalFormat.time(o.endAt)).font(.footnote.monospacedDigit()).foregroundStyle(.secondary)
                }
            }
            .frame(minWidth: 64, alignment: .trailing)
            RoundedRectangle(cornerRadius: 2).fill(o.tint).frame(width: 4).frame(maxHeight: .infinity).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(o.displayTitle).font(.body).lineLimit(2)
                    .strikethrough(o.ev.status == "cancelled")
                HStack(spacing: 6) {
                    if let place = o.ev.location, !place.isEmpty, !o.ev.busy {
                        Label(place, systemImage: "mappin.and.ellipse").labelStyle(.titleAndIcon)
                    }
                    if o.recurring { Image(systemName: "repeat").accessibilityLabel(Text("Repeats")) }
                    Text(o.cal.name)
                }
                .font(.footnote).foregroundStyle(.secondary).lineLimit(1)
            }
        }
        .padding(.vertical, 4)
        .contentShape(.rect)
        .accessibilityElement(children: .combine)
    }
}

/// A task in the agenda: the circle completes it, the row opens it.
private struct TaskAgendaRow: View {
    @Environment(AppModel.self) private var model
    let t: TaskOcc
    let open: () -> Void

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text(t.time.map { _ in CalFormat.time(t.startAt) } ?? String(localized: "all-day"))
                .font(.footnote.monospacedDigit()).foregroundStyle(.secondary)
                .frame(minWidth: 64, alignment: .trailing)
            CheckCircle(done: t.task.isDone, font: .body) { model.toggleDone(t.task) }.tint(t.tint)
            Button(action: open) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(t.task.title).strikethrough(t.task.isDone).foregroundStyle(t.task.isDone ? .secondary : .primary).lineLimit(2)
                    Label(t.listName, systemImage: "checklist").font(.footnote).foregroundStyle(.secondary).lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(Text("Task \(t.task.title), \(t.listName)"))
        }
        .padding(.vertical, 2)
    }
}

// MARK: time grid (day and week)

/// What the grid lays out: events and timed tasks side by side.
private enum GridEntry {
    case event(Occ)
    case task(TaskOcc)
    var key: String { switch self { case .event(let o): o.key; case .task(let t): t.id } }
    var start: Date { switch self { case .event(let o): o.startAt; case .task(let t): t.startAt } }
    var end: Date {
        switch self {
        case .event(let o): o.endAt
        case .task(let t): t.startAt.addingTimeInterval(TimeInterval(taskRowMinutes * 60))
        }
    }
}

/// A block being dragged: its key and how far the finger or pointer took it.
private struct GridDrag: Equatable {
    var key: String
    var offset: CGSize
}

/// Hours down, days across, all-day events and untimed tasks above. A double tap on an empty spot makes a new event
/// there; a block moves by dragging (a long press first on touch), in 15 minute steps.
struct TimeGridView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let days: [String]
    let handlers: CalHandlers
    var onNew: (String, Int) -> Void
    var onDay: ((String) -> Void)?

    @ScaledMetric(relativeTo: .caption) private var hour: CGFloat = 52
    private let gutter: CGFloat = 52
    @State private var drag: GridDrag?
    @State private var lifted = 0
    @State private var scroll = ScrollPosition(edge: .top)

    var body: some View {
        let occs = occurrences(model.cal, days: days)
        let map = byDay(occs, days: days)
        let tasks = Dictionary(grouping: model.taskLayer(from: days[0], to: addDays(days[days.count - 1], 1)), by: \.date)
        VStack(spacing: 0) {
            if days.count > 1 { header }
            allDayStrip(map, tasks: tasks)
            Divider()
            // by offset: the hour rows are placed with offsets inside a GeometryReader, where scrollTo(id) found nothing
            ScrollView {
                grid(map, tasks: tasks)
                    .frame(height: hour * 24)
            }
            .scrollPosition($scroll)
            .scrollDisabled(drag != nil)
            .onAppear { scroll.scrollTo(y: CGFloat(startHour) * hour) }
            .onChange(of: days) { scroll.scrollTo(y: CGFloat(startHour) * hour) }
        }
        #if os(iOS)
        .sensoryFeedback(.impact(weight: .medium), trigger: lifted)
        #endif
    }

    /// Scrolls to an hour before now (or 8:00), so the day opens where it happens.
    private var startHour: Int {
        days.contains(CalDay.today()) ? max(0, Calendar.current.component(.hour, from: Date()) - 1) : 8
    }

    private var header: some View {
        HStack(spacing: 0) {
            // a colour fills all the height it is offered: without a height the header took half the screen
            Color.clear.frame(width: gutter, height: 0)
            ForEach(days, id: \.self) { d in
                let today = d == CalDay.today()
                Button { onDay?(d) } label: {
                    VStack(spacing: 2) {
                        Text(CalFormat.weekday(d)).font(.caption).foregroundStyle(.secondary)
                        Text(CalFormat.dayNumber(d)).font(.title3.weight(today ? .bold : .regular))
                            .foregroundStyle(today ? Color.white : Color.primary)
                            .frame(minWidth: 32, minHeight: 32)
                            .background(today ? calendarColor : .clear, in: .circle)
                    }
                    .frame(maxWidth: .infinity, minHeight: 44)
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(Text(CalFormat.dayHeader(d)))
                .accessibilityAddTraits(today ? .isSelected : [])
            }
        }
        .padding(.vertical, 4)
    }

    @ViewBuilder private func allDayStrip(_ map: [String: [Occ]], tasks: [String: [TaskOcc]]) -> some View {
        let any = days.contains { map[$0]?.contains(where: \.allDay) == true || tasks[$0]?.contains { $0.time == nil } == true }
        if any {
            HStack(alignment: .top, spacing: 0) {
                Text("all-day").font(.caption2).foregroundStyle(.secondary).frame(width: gutter, alignment: .trailing).padding(.trailing, 6)
                ForEach(days, id: \.self) { d in
                    VStack(spacing: 2) {
                        ForEach((map[d] ?? []).filter(\.allDay)) { o in
                            EventChip(o: o, selected: handlers.selected == OccRef(o) || handlers.popover.wrappedValue == OccRef(o))
                                .onTapGesture { handlers.pick(o) }
                                .accessibilityAddTraits(.isButton)
                                .accessibilityAction { handlers.pick(o) }
                                .modifier(DraggableIf(on: canDrag(o, cal: model.cal), payload: CalDrag.event(o)))
                                .popoverIf(handlers.popover, ref: OccRef(o)) { EventPopover(ref: OccRef(o), handlers: handlers) }
                        }
                        ForEach((tasks[d] ?? []).filter { $0.time == nil }) { t in
                            TaskChip(t: t, open: { handlers.openTask(t.task) })
                                .draggable(CalDrag.task(t.task))
                        }
                    }
                    .frame(maxWidth: .infinity, minHeight: 24, alignment: .top)
                    .padding(.horizontal, 1)
                    .contentShape(.rect)
                    .dropDestination(for: String.self) { items, _ in
                        items.first.map { model.drop($0, on: d, notice: handlers.notice) } ?? false
                    }
                }
            }
            .padding(.vertical, 4)
        }
    }

    private func grid(_ map: [String: [Occ]], tasks: [String: [TaskOcc]]) -> some View {
        GeometryReader { geo in
            let colW = (geo.size.width - gutter) / CGFloat(max(1, days.count))
            ZStack(alignment: .topLeading) {
                // hour lines and labels
                ForEach(0..<24, id: \.self) { h in
                    HStack(alignment: .top, spacing: 6) {
                        Text(CalFormat.time(Calendar.current.date(bySettingHour: h, minute: 0, second: 0, of: Date()) ?? Date()))
                            .font(.caption2.monospacedDigit()).foregroundStyle(.secondary)
                            .frame(width: gutter - 6, alignment: .trailing)
                            .opacity(h == 0 ? 0 : 1)
                            .offset(y: -7)
                        Rectangle().fill(Color.separatorLine).frame(height: 0.5)
                    }
                    .frame(height: hour, alignment: .top)
                    .offset(y: CGFloat(h) * hour)
                }
                // day separators
                ForEach(1..<max(1, days.count), id: \.self) { i in
                    Rectangle().fill(Color.separatorLine).frame(width: 0.5, height: hour * 24)
                        .offset(x: gutter + colW * CGFloat(i))
                }
                // empty spots: a double tap makes a new event at that half hour
                Color.clear.contentShape(.rect)
                    .frame(width: max(0, geo.size.width - gutter), height: hour * 24)
                    .offset(x: gutter)
                    .gesture(SpatialTapGesture(count: 2).onEnded { v in
                        let i = min(days.count - 1, max(0, Int(v.location.x / colW)))
                        let minutes = Int((v.location.y / hour * 2).rounded(.down)) * 30
                        onNew(days[i], min(23 * 60 + 30, max(0, minutes)))
                    })
                    .accessibilityHidden(true)
                // events and timed tasks
                ForEach(Array(days.enumerated()), id: \.offset) { i, d in
                    let entries = (map[d] ?? []).filter { !$0.allDay }.map(GridEntry.event) + (tasks[d] ?? []).filter { $0.time != nil }.map(GridEntry.task)
                    let dayStart = CalDay.date(d)
                    ForEach(layoutDay(entries, start: { $0.start }, end: { $0.end }), id: \.item.key) { p in
                        let top = max(0, p.item.start.timeIntervalSince(dayStart)) / 3600 * hour
                        let bottom = min(24 * 3600, p.item.end.timeIntervalSince(dayStart)) / 3600 * hour
                        let w = colW / CGFloat(max(1, p.cols))
                        block(p.item, day: i, colW: colW, height: max(22, bottom - top - 1))
                            .frame(width: max(0, w - 2), height: max(22, bottom - top - 1))
                            .offset(x: gutter + colW * CGFloat(i) + w * CGFloat(p.col) + 1, y: top)
                            .offset(drag?.key == p.item.key ? drag!.offset : .zero)
                            .zIndex(drag?.key == p.item.key ? 1 : 0)
                    }
                }
                // now
                TimelineView(.everyMinute) { ctx in
                    let today = CalDay.today()
                    if let i = days.firstIndex(of: today) {
                        let y = ctx.date.timeIntervalSince(CalDay.date(today)) / 3600 * hour
                        HStack(spacing: 0) {
                            Circle().fill(calendarColor).frame(width: 8, height: 8)
                            Rectangle().fill(calendarColor).frame(height: 1.5)
                        }
                        .frame(width: colW + 4)
                        .offset(x: gutter + colW * CGFloat(i) - 4, y: y - 4)
                        .accessibilityHidden(true)
                    }
                }
                .allowsHitTesting(false)
            }
        }
    }

    // MARK: blocks and dragging

    @ViewBuilder private func block(_ e: GridEntry, day: Int, colW: CGFloat, height: CGFloat) -> some View {
        let lift = drag?.key == e.key && !reduceMotion
        switch e {
        case .event(let o):
            let ref = OccRef(o)
            EventBlock(o: o, selected: handlers.selected == ref || handlers.popover.wrappedValue == ref, compact: height < 36)
                .scaleEffect(lift ? 1.02 : 1)
                .shadow(color: .black.opacity(lift ? 0.25 : 0), radius: lift ? 8 : 0, y: lift ? 4 : 0)
                .gesture(moveGesture(key: o.key, allowed: canDrag(o, cal: model.cal), colW: colW, day: day) { days, minutes in
                    guard let patch = movePatch(o, days: days, minutes: minutes) else { return false }
                    model.editOcc(o, patch)
                    return true
                })
                .simultaneousGesture(TapGesture(count: 2).onEnded { handlers.details(o) })
                .simultaneousGesture(TapGesture().onEnded { if drag == nil { handlers.pick(o) } })
                .accessibilityAction { handlers.pick(o) }
                .accessibilityActions {
                    if canDrag(o, cal: model.cal) {
                        Button("Move 15 Minutes Later") { if let p = movePatch(o, days: 0, minutes: 15) { model.editOcc(o, p) } }
                        Button("Move 15 Minutes Earlier") { if let p = movePatch(o, days: 0, minutes: -15) { model.editOcc(o, p) } }
                    }
                }
                .popoverIf(handlers.popover, ref: ref) { EventPopover(ref: ref, handlers: handlers) }
        case .task(let t):
            TaskBlock(t: t, open: { handlers.openTask(t.task) })
                .scaleEffect(lift ? 1.02 : 1)
                .shadow(color: .black.opacity(lift ? 0.25 : 0), radius: lift ? 8 : 0, y: lift ? 4 : 0)
                .gesture(moveGesture(key: t.id, allowed: true, colW: colW, day: day) { days, minutes in
                    let at = (Calendar.current.date(byAdding: .day, value: days, to: t.startAt) ?? t.startAt).addingTimeInterval(TimeInterval(minutes * 60))
                    let wall = wallIn(at, nil)
                    model.moveTask(t.task, date: String(wall.prefix(10)), time: String(wall.suffix(5)), keepTime: false)
                    return true
                })
        }
    }

    /// Lifts after a long press on touch, at once with a pointer on the Mac. On release the block settles on its 15
    /// minute slot in 120 ms; a refused move goes back in 200 ms with a message (D-102). Reduce Motion: no lift, no
    /// settling, the block still follows the finger.
    private func moveGesture(key: String, allowed: Bool, colW: CGFloat, day: Int, commit: @escaping (Int, Int) -> Bool) -> some Gesture {
        #if os(iOS)
        return LongPressGesture(minimumDuration: 0.35).sequenced(before: DragGesture(minimumDistance: 0))
            .onChanged { v in
                guard case .second(true, let d) = v else { return }
                guard allowed else { return }
                if drag?.key != key {
                    lifted += 1
                    withAnimation(reduceMotion ? nil : .easeOut(duration: 0.12)) { drag = GridDrag(key: key, offset: .zero) }
                }
                if let d { drag = GridDrag(key: key, offset: d.translation) }
            }
            .onEnded { v in
                guard case .second(true, let d) = v else { return }
                guard allowed else { handlers.notice(String(localized: "You can’t change events in this calendar.")); return }
                finish(key: key, translation: d?.translation ?? .zero, colW: colW, day: day, commit: commit)
            }
        #else
        return DragGesture(minimumDistance: 4)
            .onChanged { v in
                guard allowed else { return }
                drag = GridDrag(key: key, offset: v.translation)
            }
            .onEnded { v in
                guard allowed else { handlers.notice(String(localized: "You can’t change events in this calendar.")); return }
                finish(key: key, translation: v.translation, colW: colW, day: day, commit: commit)
            }
        #endif
    }

    private func finish(key: String, translation: CGSize, colW: CGFloat, day: Int, commit: @escaping (Int, Int) -> Bool) {
        let shift = colW > 0 ? Int((translation.width / colW).rounded()) : 0
        let dDays = min(days.count - 1, max(0, day + shift)) - day
        let minutes = snappedMinutes(points: translation.height, hourHeight: hour)
        let snapped = CGSize(width: CGFloat(dDays) * colW, height: CGFloat(minutes) / 60 * hour)
        if dDays == 0 && minutes == 0 {
            // nothing moved: back to its place
            withAnimation(reduceMotion ? nil : .timingCurve(0.77, 0, 0.175, 1, duration: 0.2)) { drag = nil }
            return
        }
        if reduceMotion {
            if !commit(dDays, minutes) { handlers.notice(String(localized: "The event could not be moved.")) }
            drag = nil
            return
        }
        withAnimation(.easeOut(duration: 0.12)) { drag = GridDrag(key: key, offset: snapped) }
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(120))
            if commit(dDays, minutes) {
                // the block is drawn at its new place now; the offset goes without animation
                var t = Transaction(); t.disablesAnimations = true
                withTransaction(t) { drag = nil }
            } else {
                withAnimation(.timingCurve(0.77, 0, 0.175, 1, duration: 0.2)) { drag = nil }
                handlers.notice(String(localized: "The event could not be moved."))
            }
        }
    }
}

/// An event in the time grid: its colour as a bar and a tint, the title in text (D-103).
struct EventBlock: View {
    let o: Occ
    let selected: Bool
    let compact: Bool

    var body: some View {
        HStack(spacing: 0) {
            Rectangle().fill(o.tint).frame(width: 3)
            VStack(alignment: .leading, spacing: 1) {
                Text(o.displayTitle).font(.caption.weight(.semibold)).lineLimit(compact ? 1 : 3)
                if !compact {
                    Text(CalFormat.time(o.startAt)).font(.caption2).foregroundStyle(.secondary)
                    if let place = o.ev.location, !place.isEmpty, !o.ev.busy { Text(place).font(.caption2).foregroundStyle(.secondary).lineLimit(1) }
                }
            }
            .padding(.horizontal, 4).padding(.vertical, 2)
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(o.tint.opacity(selected ? 0.45 : 0.18), in: .rect(cornerRadius: 5))
        .background(.background, in: .rect(cornerRadius: 5)) // opaque while it is dragged over others
        .overlay { if o.ev.status == "tentative" { RoundedRectangle(cornerRadius: 5).strokeBorder(o.tint, style: StrokeStyle(lineWidth: 1, dash: [3, 2])) } }
        .clipShape(.rect(cornerRadius: 5))
        .contentShape(.rect)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("\(o.displayTitle), \(CalFormat.when(o)), \(o.cal.name)"))
        .accessibilityAddTraits(selected ? [.isButton, .isSelected] : .isButton)
    }
}

/// A timed task in the grid: a narrow row with its circle, the list's colour as an outline, not a fill, so it does not
/// read as an event (D-094, D-103).
private struct TaskBlock: View {
    @Environment(AppModel.self) private var model
    let t: TaskOcc
    let open: () -> Void

    var body: some View {
        HStack(spacing: 4) {
            CheckCircle(done: t.task.isDone, font: .caption) { model.toggleDone(t.task) }.tint(t.tint)
            Text(t.task.title).font(.caption2.weight(.medium)).lineLimit(1)
                .strikethrough(t.task.isDone).foregroundStyle(t.task.isDone ? .secondary : .primary)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 3)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .background(.background, in: .rect(cornerRadius: 5))
        .overlay { RoundedRectangle(cornerRadius: 5).strokeBorder(t.tint.opacity(0.7), lineWidth: 1) }
        .contentShape(.rect)
        .onTapGesture(perform: open)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(Text("Task \(t.task.title), \(CalFormat.time(t.startAt)), \(t.listName)"))
        .accessibilityAction(named: Text("Open Task"), open)
    }
}

/// An untimed task in the all-day lane or a month cell.
struct TaskChip: View {
    @Environment(AppModel.self) private var model
    let t: TaskOcc
    let open: () -> Void

    var body: some View {
        HStack(spacing: 3) {
            CheckCircle(done: t.task.isDone, font: .caption2) { model.toggleDone(t.task) }.tint(Color(hex: t.color))
            Text(t.task.title).font(.caption2).lineLimit(1)
                .strikethrough(t.task.isDone).foregroundStyle(t.task.isDone ? .secondary : .primary)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 2)
        .contentShape(.rect)
        .onTapGesture(perform: open)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(Text("Task \(t.task.title), \(t.listName)"))
        .accessibilityAction(named: Text("Open Task"), open)
    }
}

/// An all-day event or a month cell's event: a dot of its colour and the title.
struct EventChip: View {
    let o: Occ
    var selected = false

    var body: some View {
        HStack(spacing: 4) {
            CalDot(color: o.tint, size: 7)
            Text(o.displayTitle).font(.caption2).lineLimit(1)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 4).padding(.vertical, 2)
        .background(o.allDay ? o.tint.opacity(selected ? 0.45 : 0.18) : (selected ? o.tint.opacity(0.25) : .clear), in: .rect(cornerRadius: 4))
        .contentShape(.rect)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("\(o.displayTitle), \(CalFormat.when(o)), \(o.cal.name)"))
    }
}

/// `.draggable` only for what the user may move.
private struct DraggableIf: ViewModifier {
    let on: Bool
    let payload: String
    func body(content: Content) -> some View {
        if on { content.draggable(payload) } else { content }
    }
}

extension View {
    /// The Mac's event popover (MacKalPopover), anchored to the block; iPhone and iPad open the detail instead.
    @ViewBuilder func popoverIf<P: View>(_ popover: Binding<OccRef?>, ref: OccRef, @ViewBuilder content: @escaping () -> P) -> some View {
        #if os(macOS)
        self.popover(isPresented: Binding(get: { popover.wrappedValue == ref }, set: { if !$0, popover.wrappedValue == ref { popover.wrappedValue = nil } }),
                     arrowEdge: .trailing, content: content)
        #else
        self
        #endif
    }
}

// MARK: month

struct MonthGridView: View {
    @Environment(AppModel.self) private var model
    let month: String
    let handlers: CalHandlers
    var onDay: (String) -> Void
    /// iPhone: dots only, the day opens below; iPad and Mac: titles in the cells.
    var compact: Bool

    var body: some View {
        let days = CalDay.monthGrid(month)
        let map = byDay(occurrences(model.cal, days: days), days: days)
        let tasks = Dictionary(grouping: model.taskLayer(from: days[0], to: addDays(days[days.count - 1], 1)), by: \.date)
        let today = CalDay.today()
        VStack(spacing: 0) {
            HStack(spacing: 0) {
                ForEach(days.prefix(7), id: \.self) { d in
                    Text(CalFormat.weekday(d)).font(.caption).foregroundStyle(.secondary).frame(maxWidth: .infinity)
                }
            }
            .padding(.vertical, 6)
            Divider()
            GeometryReader { geo in
                let rowH = geo.size.height / 6
                VStack(spacing: 0) {
                    ForEach(0..<6, id: \.self) { r in
                        HStack(spacing: 0) {
                            ForEach(days[(r * 7)..<(r * 7 + 7)], id: \.self) { d in
                                cell(d, items: map[d] ?? [], tasks: tasks[d] ?? [], inMonth: d.prefix(7) == month.prefix(7), today: d == today, height: rowH)
                            }
                        }
                        Divider()
                    }
                }
            }
        }
    }

    private func cell(_ d: String, items: [Occ], tasks: [TaskOcc], inMonth: Bool, today: Bool, height: CGFloat) -> some View {
        let fit = max(0, Int((height - 30) / 18))
        let shownEvents = Array(items.prefix(fit)), shownTasks = Array(tasks.prefix(max(0, fit - shownEvents.count)))
        let more = items.count + tasks.count - shownEvents.count - shownTasks.count
        return VStack(alignment: compact ? .center : .leading, spacing: 2) {
            Text(CalFormat.dayNumber(d))
                .font(.callout.weight(today ? .bold : .regular).monospacedDigit())
                .foregroundStyle(today ? Color.white : inMonth ? Color.primary : Color.secondary)
                .frame(minWidth: 26, minHeight: 26)
                .background(today ? calendarColor : .clear, in: .circle)
            if compact {
                HStack(spacing: 3) {
                    ForEach(items.prefix(3)) { CalDot(color: $0.tint, size: 6) }
                    // a task is a ring, an event a dot: not told apart by colour alone (D-103)
                    if items.count < 3, let t = tasks.first {
                        Circle().strokeBorder(Color(hex: t.color), lineWidth: 1.2).frame(width: 6, height: 6).accessibilityHidden(true)
                    }
                }
            } else {
                ForEach(shownEvents) { o in
                    EventChip(o: o, selected: handlers.selected == OccRef(o) || handlers.popover.wrappedValue == OccRef(o))
                        .onTapGesture { handlers.pick(o) }
                        .accessibilityAddTraits(.isButton)
                        .accessibilityAction { handlers.pick(o) }
                        .modifier(DraggableIf(on: canDrag(o, cal: model.cal), payload: CalDrag.event(o)))
                        .popoverIf(handlers.popover, ref: OccRef(o)) { EventPopover(ref: OccRef(o), handlers: handlers) }
                }
                ForEach(shownTasks) { t in
                    TaskChip(t: t, open: { handlers.openTask(t.task) }).draggable(CalDrag.task(t.task))
                }
                if more > 0, fit > 0 {
                    Text("\(more) more").font(.caption2).foregroundStyle(.secondary).padding(.leading, 4)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(3)
        .frame(maxWidth: .infinity, minHeight: height, maxHeight: height, alignment: .top)
        .background(inMonth ? Color.clear : Color.tertiaryFill.opacity(0.25))
        .contentShape(.rect)
        .onTapGesture { onDay(d) }
        .dropDestination(for: String.self) { payloads, _ in
            payloads.first.map { model.drop($0, on: d, notice: handlers.notice) } ?? false
        }
        .accessibilityElement(children: compact ? .ignore : .contain)
        .accessibilityLabel(Text("\(CalFormat.dayHeader(d)), \(items.count) events, \(tasks.count) tasks"))
        .accessibilityAddTraits(.isButton)
    }
}

// MARK: Mac popover

/// An event clicked in the Mac's week or month (MacKalPopover): what, when, where, the calendar, the way to join, the
/// start of the notes; Show Details opens the inspector.
struct EventPopover: View {
    @Environment(AppModel.self) private var model
    let ref: OccRef
    let handlers: CalHandlers

    var body: some View {
        if let o = model.cal.find(id: ref.id, rid: ref.rid) {
            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    CalDot(color: o.tint, size: 10)
                    Text(o.displayTitle).font(.title3.weight(.semibold)).lineLimit(3).textSelection(.enabled)
                }
                if let place = o.ev.location, !place.isEmpty, !o.ev.busy {
                    Label(place, systemImage: "mappin.and.ellipse").foregroundStyle(.secondary).lineLimit(2)
                }
                Label(CalFormat.when(o), systemImage: "clock")
                if let r = CalFormat.repeatLabel(o.master) { Label(r, systemImage: "repeat").foregroundStyle(.secondary) }
                Label(o.cal.name, systemImage: "calendar").foregroundStyle(.secondary)
                let alarms = model.cal.alarmsOf(o.master.id)
                if !alarms.isEmpty {
                    Label(alarms.compactMap { $0.offsetMin.map { CalFormat.alarm($0, allDay: o.allDay) } }.joined(separator: ", "), systemImage: "bell")
                        .foregroundStyle(.secondary)
                }
                if !o.ev.busy, let join = safeWebURL(o.ev.conferenceUrl) {
                    Link(destination: join) { Label("Join Video Call", systemImage: "video") }
                }
                if !o.ev.notes.isEmpty, !o.ev.busy {
                    Divider()
                    Text(o.ev.notes).font(.callout).lineLimit(4).foregroundStyle(.secondary)
                }
                Divider()
                HStack {
                    Spacer()
                    Button("Show Details") { handlers.popover.wrappedValue = nil; handlers.details(o) }
                        .keyboardShortcut(.defaultAction)
                }
            }
            .font(.callout)
            .padding(16)
            .frame(width: 300, alignment: .leading)
        }
    }
}

// MARK: mini month (sidebar)

struct MiniMonth: View {
    @Environment(AppModel.self) private var model
    @Binding var day: String
    @State private var month: String = CalDay.monthStart(CalDay.today())

    var body: some View {
        let days = CalDay.monthGrid(month)
        let busy = Set(byDay(occurrences(model.cal, days: days), days: days).filter { !$0.value.isEmpty }.keys)
        VStack(spacing: 6) {
            HStack {
                Text(CalFormat.month(month)).font(.headline)
                Spacer()
                Button { month = CalDay.addMonths(month, -1) } label: { Image(systemName: "chevron.left").frame(width: 32, height: 32) }
                    .accessibilityLabel(Text("Previous Month"))
                Button { month = CalDay.addMonths(month, 1) } label: { Image(systemName: "chevron.right").frame(width: 32, height: 32) }
                    .accessibilityLabel(Text("Next Month"))
            }
            .buttonStyle(.borderless)
            let cols = Array(repeating: GridItem(.flexible(), spacing: 0), count: 7)
            LazyVGrid(columns: cols, spacing: 2) {
                ForEach(days.prefix(7), id: \.self) { Text(CalFormat.weekday($0).prefix(2)).font(.caption2).foregroundStyle(.secondary) }
                ForEach(days, id: \.self) { d in
                    let sel = d == day, today = d == CalDay.today()
                    Button { day = d } label: {
                        VStack(spacing: 1) {
                            Text(CalFormat.dayNumber(d)).font(.caption.monospacedDigit().weight(today ? .bold : .regular))
                                .foregroundStyle(sel ? Color.white : today ? calendarColor : d.prefix(7) == month.prefix(7) ? .primary : .secondary)
                                .frame(width: 26, height: 26)
                                .background(sel ? (today ? calendarColor : Color.primary) : .clear, in: .circle)
                            Circle().fill(busy.contains(d) ? Color.secondary : .clear).frame(width: 4, height: 4)
                        }
                        .frame(maxWidth: .infinity, minHeight: 34)
                        .contentShape(.rect)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Text(CalFormat.dayHeader(d)))
                    .accessibilityAddTraits(sel ? .isSelected : [])
                }
            }
        }
        .onChange(of: day) { month = CalDay.monthStart(day) }
        .onAppear { month = CalDay.monthStart(day) }
    }
}
