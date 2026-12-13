#if os(macOS)
import RemioCore
import SwiftUI

/// Icons of the inspector's rows in the text colour, not tinted (MacUkoly).
struct MacFormLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 8) {
            configuration.icon.foregroundStyle(.secondary).frame(width: 18)
            configuration.title
        }
    }
}

/// Tags of the task in the Organisation group: its tags as chips (a click removes one), the list's other tags in a
/// menu and a field for a new one (MacUkoly, the web's tag row).
struct MacTagsRow: View {
    @Environment(AppModel.self) private var model
    let task: TaskItem
    @State private var draft = ""

    var body: some View {
        let all = model.extras.tags[task.listId] ?? []
        let mine = model.extras.tags(of: task.id, in: task.listId)
        let others = all.filter { t in !mine.contains { $0.id == t.id } }
        LabeledContent {
            HStack(spacing: 5) {
                if mine.isEmpty && draft.isEmpty {
                    Text("No tags").foregroundStyle(.secondary)
                }
                ForEach(mine) { tag in
                    Button { model.toggleTag(tag, on: task) } label: { TagChip(tag: tag) }
                        .buttonStyle(.plain)
                        .help(Text("Remove Tag"))
                }
                TextField("Add", text: $draft)
                    .textFieldStyle(.plain)
                    .lineLimit(1)
                    .fixedSize()
                    .onSubmit {
                        model.addTag(named: draft, to: task)
                        draft = ""
                    }
                if !others.isEmpty {
                    Menu {
                        ForEach(others) { tag in
                            Button { model.toggleTag(tag, on: task) } label: { Text(verbatim: "#\(tag.name)") }
                        }
                    } label: { Image(systemName: "number") }
                    .menuStyle(.borderlessButton)
                    .menuIndicator(.hidden)
                    .fixedSize()
                    .help(Text("Tags"))
                }
            }
        } label: { Label("Tags", systemImage: "number") }
    }
}

/// A tag as a coloured capsule (MacUkoly sidebar and inspector).
struct TagChip: View {
    let tag: Tag

    var body: some View {
        let c = Color(hex: tag.color)
        Text(verbatim: "#\(tag.name)")
            .font(.caption.weight(.semibold))
            .foregroundStyle(c)
            .padding(.horizontal, 8).padding(.vertical, 2)
            .background(c.opacity(0.16), in: .capsule)
    }
}

/// The attachments' drop zone: a dashed box that also opens the file panel on a click (MacUkoly).
struct MacDropZone: View {
    let open: () -> Void
    @State private var targeted = false

    var body: some View {
        Button(action: open) {
            Label("Drag a file here or click", systemImage: "square.and.arrow.up")
                .frame(maxWidth: .infinity, minHeight: 44)
                .foregroundStyle(Color.accentColor)
                .background(RoundedRectangle(cornerRadius: 10)
                    .strokeBorder(Color.accentColor.opacity(0.4), style: StrokeStyle(lineWidth: 1.5, dash: [5, 4])))
                .contentShape(.rect)
        }
        .buttonStyle(.plain)
    }
}
#endif

#if os(macOS)
/// The smart lists as coloured tiles, two by two, Completed across the whole width (MacUkoly). The current one has a
/// ring in its colour.
struct MacSmartTiles: View {
    @Environment(AppModel.self) private var model
    @Binding var destination: Destination?

    var body: some View {
        VStack(spacing: 6) {
            HStack(spacing: 6) { tile(.today); tile(.scheduled) }
            HStack(spacing: 6) { tile(.all); tile(.urgent) }
            tile(.done, wide: true)
        }
        .padding(.horizontal, 2)
    }

    private func tile(_ smart: Smart, wide: Bool = false) -> some View {
        let selected = destination == .smart(smart)
        let count = model.library.count(smart)
        return Button { destination = .smart(smart) } label: {
            Group {
                if wide {
                    HStack(spacing: 7) {
                        Image(systemName: smart.macSymbol).font(.system(size: 13, weight: .semibold))
                        Text(smart.title).font(.system(size: 12, weight: .semibold))
                        Spacer()
                        Text(count, format: .number).font(.system(size: 15, weight: .bold)).monospacedDigit()
                    }
                    .padding(.horizontal, 9).padding(.vertical, 6)
                } else {
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Image(systemName: smart.macSymbol).font(.system(size: 15, weight: .semibold))
                            Spacer()
                            Text(count, format: .number).font(.system(size: 19, weight: .bold)).monospacedDigit()
                        }
                        Text(smart.title).font(.system(size: 12, weight: .semibold)).lineLimit(1)
                    }
                    .padding(.horizontal, 9).padding(.vertical, 7)
                }
            }
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(smart.macTileColor, in: .rect(cornerRadius: 10))
            .padding(3)
            .overlay {
                if selected { RoundedRectangle(cornerRadius: 12).strokeBorder(smart.macTileColor, lineWidth: 1.5) }
            }
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(smart.title))
        .accessibilityValue(Text("\(count) tasks"))
        .accessibilityAddTraits(selected ? [.isButton, .isSelected] : .isButton)
    }
}

extension Smart {
    /// The tiles' icons in MacUkoly: two calendars, a tray, an alarm clock and a check.
    var macSymbol: String {
        switch self {
        case .today: "calendar"
        case .scheduled: "calendar.badge.clock"
        case .all: "tray"
        case .urgent: "alarm"
        case .done: "checkmark"
        }
    }

    /// The tile's fill: the design's colours, which carry white text in both light and dark mode.
    var macTileColor: Color {
        switch self {
        case .today: Color(hex: "#0071e3")
        case .scheduled: Color(hex: "#b3261e")
        case .all: .adaptive(light: "#3a3a3c", dark: "#48484a")
        case .urgent: Color(hex: "#d92b50")
        case .done: Color(hex: "#6b7785")
        }
    }
}

/// Every tag once, as chips under Tags; a click shows the open tasks with it (MacUkoly).
struct MacTagChips: View {
    @Environment(AppModel.self) private var model
    @Binding var destination: Destination?

    var body: some View {
        FlowLayout(spacing: 5) {
            ForEach(model.extras.tagNames) { tag in
                let key = tag.name.lowercased()
                Button { destination = .tag(key) } label: {
                    TagChip(tag: tag)
                        .overlay {
                            if destination == .tag(key) { Capsule().strokeBorder(Color(hex: tag.color), lineWidth: 1) }
                        }
                }
                .buttonStyle(.plain)
            }
        }
    }
}

/// Lays its children out in rows, wrapping to the next row when one is full.
struct FlowLayout: Layout {
    var spacing: CGFloat = 6

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let rows = rows(subviews, width: proposal.width ?? .infinity)
        let height = rows.map(\.height).reduce(0, +) + spacing * CGFloat(max(rows.count - 1, 0))
        return CGSize(width: proposal.width ?? rows.map(\.width).max() ?? 0, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for row in rows(subviews, width: bounds.width) {
            var x = bounds.minX
            for i in row.items {
                let size = subviews[i].sizeThatFits(.unspecified)
                subviews[i].place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(size))
                x += size.width + spacing
            }
            y += row.height + spacing
        }
    }

    private func rows(_ subviews: Subviews, width: CGFloat) -> [(items: [Int], width: CGFloat, height: CGFloat)] {
        var rows: [(items: [Int], width: CGFloat, height: CGFloat)] = []
        var cur: (items: [Int], width: CGFloat, height: CGFloat) = ([], 0, 0)
        for i in subviews.indices {
            let size = subviews[i].sizeThatFits(.unspecified)
            let add = cur.items.isEmpty ? size.width : cur.width + spacing + size.width
            if add > width && !cur.items.isEmpty {
                rows.append(cur)
                cur = ([i], size.width, size.height)
            } else {
                cur = (cur.items + [i], add, max(cur.height, size.height))
            }
        }
        if !cur.items.isEmpty { rows.append(cur) }
        return rows
    }
}
#endif
