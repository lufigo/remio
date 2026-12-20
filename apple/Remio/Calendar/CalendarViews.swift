import RemioCore
import SwiftUI

// The calendar's views (artifact IphoneKalAgenda, IphoneKalDen, IpadKalTyden, IpadKalMesic, MacKalTyden, MacKalMesic):
// an agenda, a time grid of one day or a week, a month. Times are in the device's zone, floating ones as written.

// MARK: agenda

/// The days ahead that have something on them, from `day` on.
struct CalAgendaView: View {
    @Environment(AppModel.self) private var model
    let day: String
    @Binding var selection: OccRef?

    private var days: [String] { (0..<90).map { addDays(day, $0) } }

    var body: some View {
        let ds = days
        let map = byDay(occurrences(model.cal, days: ds), days: ds)
        let shown = ds.filter { map[$0]?.isEmpty == false }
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

// MARK: time grid (day and week)

/// Hours down, days across, all-day events above. A double tap on an empty spot makes a new event there.
struct TimeGridView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let days: [String]
    @Binding var selection: OccRef?
    var onNew: (String, Int) -> Void
    var onDay: ((String) -> Void)?

    @ScaledMetric(relativeTo: .caption) private var hour: CGFloat = 52
    private let gutter: CGFloat = 52

    var body: some View {
        let occs = occurrences(model.cal, days: days)
        let map = byDay(occs, days: days)
        VStack(spacing: 0) {
            if days.count > 1 { header }
            allDayStrip(map)
            Divider()
            ScrollViewReader { proxy in
                ScrollView {
                    grid(map)
                        .frame(height: hour * 24)
                }
                .onAppear { proxy.scrollTo(startHour, anchor: .top) }
                .onChange(of: days) { proxy.scrollTo(startHour, anchor: .top) }
            }
        }
    }

    /// Scrolls to an hour before now (or 8:00), so the day opens where it happens.
    private var startHour: Int {
        days.contains(CalDay.today()) ? max(0, Calendar.current.component(.hour, from: Date()) - 1) : 8
    }

    private var header: some View {
        HStack(spacing: 0) {
            Color.clear.frame(width: gutter)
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

    @ViewBuilder private func allDayStrip(_ map: [String: [Occ]]) -> some View {
        let any = days.contains { map[$0]?.contains(where: \.allDay) == true }
        if any {
            HStack(alignment: .top, spacing: 0) {
                Text("all-day").font(.caption2).foregroundStyle(.secondary).frame(width: gutter, alignment: .trailing).padding(.trailing, 6)
                ForEach(days, id: \.self) { d in
                    VStack(spacing: 2) {
                        ForEach((map[d] ?? []).filter(\.allDay)) { o in
                            Button { selection = OccRef(o) } label: { EventChip(o: o, selected: selection == OccRef(o)) }
                                .buttonStyle(.plain)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .top)
                    .padding(.horizontal, 1)
                }
            }
            .padding(.vertical, 4)
        }
    }

    private func grid(_ map: [String: [Occ]]) -> some View {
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
                    .id(h)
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
                // events
                ForEach(Array(days.enumerated()), id: \.offset) { i, d in
                    let timed = (map[d] ?? []).filter { !$0.allDay }
                    let dayStart = CalDay.date(d)
                    ForEach(layoutDay(timed, start: { $0.startAt }, end: { $0.endAt }), id: \.item.key) { p in
                        let o = p.item
                        let top = max(0, o.startAt.timeIntervalSince(dayStart)) / 3600 * hour
                        let bottom = min(24 * 3600, o.endAt.timeIntervalSince(dayStart)) / 3600 * hour
                        let w = colW / CGFloat(max(1, p.cols))
                        Button { selection = OccRef(o) } label: {
                            EventBlock(o: o, selected: selection == OccRef(o), compact: bottom - top < 36)
                        }
                        .buttonStyle(.plain)
                        .frame(width: max(0, w - 2), height: max(22, bottom - top - 1))
                        .offset(x: gutter + colW * CGFloat(i) + w * CGFloat(p.col) + 1, y: top)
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
        .overlay { if o.ev.status == "tentative" { RoundedRectangle(cornerRadius: 5).strokeBorder(o.tint, style: StrokeStyle(lineWidth: 1, dash: [3, 2])) } }
        .clipShape(.rect(cornerRadius: 5))
        .contentShape(.rect)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text("\(o.displayTitle), \(CalFormat.when(o)), \(o.cal.name)"))
        .accessibilityAddTraits(selected ? [.isButton, .isSelected] : .isButton)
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

// MARK: month

struct MonthGridView: View {
    @Environment(AppModel.self) private var model
    let month: String
    @Binding var selection: OccRef?
    var onDay: (String) -> Void
    /// iPhone: dots only, the day opens below; iPad and Mac: titles in the cells.
    var compact: Bool

    var body: some View {
        let days = CalDay.monthGrid(month)
        let map = byDay(occurrences(model.cal, days: days), days: days)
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
                                cell(d, items: map[d] ?? [], inMonth: d.prefix(7) == month.prefix(7), today: d == today, height: rowH)
                            }
                        }
                        Divider()
                    }
                }
            }
        }
    }

    private func cell(_ d: String, items: [Occ], inMonth: Bool, today: Bool, height: CGFloat) -> some View {
        let fit = max(0, Int((height - 30) / 18))
        return VStack(alignment: compact ? .center : .leading, spacing: 2) {
            Text(CalFormat.dayNumber(d))
                .font(.callout.weight(today ? .bold : .regular).monospacedDigit())
                .foregroundStyle(today ? Color.white : inMonth ? Color.primary : Color.secondary)
                .frame(minWidth: 26, minHeight: 26)
                .background(today ? calendarColor : .clear, in: .circle)
            if compact {
                HStack(spacing: 3) {
                    ForEach(items.prefix(3)) { CalDot(color: $0.tint, size: 6) }
                }
            } else {
                ForEach(items.prefix(fit)) { o in
                    Button { selection = OccRef(o) } label: { EventChip(o: o, selected: selection == OccRef(o)) }.buttonStyle(.plain)
                }
                if items.count > fit, fit > 0 {
                    Text("\(items.count - fit) more").font(.caption2).foregroundStyle(.secondary).padding(.leading, 4)
                }
            }
            Spacer(minLength: 0)
        }
        .padding(3)
        .frame(maxWidth: .infinity, minHeight: height, maxHeight: height, alignment: .top)
        .background(inMonth ? Color.clear : Color.tertiaryFill.opacity(0.25))
        .contentShape(.rect)
        .onTapGesture { onDay(d) }
        .accessibilityElement(children: compact ? .ignore : .contain)
        .accessibilityLabel(Text("\(CalFormat.dayHeader(d)), \(items.count) events"))
        .accessibilityAddTraits(.isButton)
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
