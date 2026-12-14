import SwiftUI
import RemioCore

#if os(macOS)
/// "Hledat … ⌘F" at the top of a list column (MacPoznamky, MacUkoly), not in the window toolbar, which would lie
/// over the inspector. Escape clears it.
struct MacSearchField: View {
    @Binding var text: String
    let prompt: Text
    var focused: FocusState<Bool>.Binding
    /// In a toolbar: no margins of its own.
    var compact = false

    var body: some View {
        HStack(spacing: 6) {
            Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
            TextField(text: $text, prompt: prompt) { prompt }
                .textFieldStyle(.plain)
                .focused(focused)
                .onExitCommand { text = ""; focused.wrappedValue = false }
            if text.isEmpty {
                Text(verbatim: "⌘F").font(.caption).foregroundStyle(.tertiary)
            } else {
                Button { text = "" } label: { Image(systemName: "xmark.circle.fill") }
                    .buttonStyle(.plain).foregroundStyle(.secondary)
                    .accessibilityLabel(Text("Clear"))
            }
        }
        .padding(.horizontal, compact ? 12 : 10).frame(height: compact ? MacBar.height : 30)
        // in the toolbar the glass is the capsule
        .background(compact ? Color.clear : Color.tertiaryFill.opacity(0.6), in: .capsule)
        .macGlass(compact)
        .padding(.horizontal, compact ? 0 : 16).padding(.top, compact ? 0 : 14).padding(.bottom, compact ? 0 : 8)
    }
}
#endif

#if os(macOS)
/// The signed-in user's initial at the end of the sidebar's footer (MacUkoly, MacPoznamky); a click opens Settings.
struct MacAccountAvatar: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        if let me = model.me {
            SettingsLink {
                PeerAvatar(name: me.displayName, color: NotePalette.color(for: me.id), size: 20)
                    // a 28-point click area around the 20-point avatar, the footer keeps its height
                    .padding(4).contentShape(.circle).padding(-4)
            }
            .buttonStyle(.plain)
            .help(Text(verbatim: me.displayName))
            .accessibilityLabel(Text("Account"))
        }
    }
}
#endif

#if os(macOS)
/// An empty toolbar section over an inspector (MacUkoly, MacPoznamky): without it the window's toolbar runs on over
/// the inspector and the buttons of the column beside it end up above the panel.
@ToolbarContentBuilder
var macInspectorToolbar: some ToolbarContent {
    if #available(macOS 26.0, *) {
        ToolbarSpacer(.flexible)
    }
}
#endif

#if os(macOS)
extension View {
    /// The toolbar capsules of MacUkoly: glass on macOS 26, a material before it.
    @ViewBuilder func macGlass(_ on: Bool = true) -> some View {
        if !on { self }
        else if #available(macOS 26.0, *) { self.glassEffect(.regular, in: .capsule) }
        else { self.background(.regularMaterial, in: .capsule).overlay(Capsule().strokeBorder(.separator)) }
    }
}

/// New Task, the inspector and Find at the top right of the task list, ending where the inspector starts (MacUkoly).
/// They sit in the list column, not the window toolbar: the toolbar runs on over the inspector.
struct MacTaskBar: View {
    var canAdd: Bool
    @Binding var inspector: Bool
    @Binding var query: String
    var focused: FocusState<Bool>.Binding
    let add: () -> Void

    var body: some View {
        HStack(spacing: MacBar.gap) {
            MacBarCapsule {
                Button(action: add) { Image(systemName: "plus").macBarButton() }
                    .disabled(!canAdd)
                    .help(Text("New Task"))
                    .accessibilityLabel(Text("New Task"))
                Button { inspector.toggle() } label: { Image(systemName: "sidebar.trailing").macBarButton(on: inspector) }
                    .help(Text("Inspector"))
                    .accessibilityLabel(Text("Inspector"))
                    .accessibilityAddTraits(inspector ? .isSelected : [])
            }
            MacSearchField(text: $query, prompt: Text("Find"), focused: focused, compact: true)
                .frame(width: 220)
        }
    }
}
#endif

#if os(macOS)
/// Sizes of the top bars' capsules, as the toolbars of Apple's own apps (Notes, Reminders): 36 points high with
/// 34 × 30 buttons and 16-point symbols, 12 points between capsules.
enum MacBar {
    static let height: CGFloat = 36
    static let button = CGSize(width: 34, height: 30)
    static let gap: CGFloat = 12
    /// From the column's top edge, so a capsule sits in the middle of the 52-point toolbar.
    static let top: CGFloat = 8
    static let side: CGFloat = 16
}

/// A glass capsule of buttons in a column's top bar (MacUkoly, MacPoznamky).
struct MacBarCapsule<Content: View>: View {
    @ViewBuilder let content: Content

    var body: some View {
        HStack(spacing: 0) { content }
            .buttonStyle(.plain)
            .font(.system(size: 16, weight: .regular))
            .foregroundStyle(.primary)
            .padding(3)
            .macGlass()
            // a new window puts its first button in focus: no ring around Aa there, the keyboard still reaches them
            .focusEffectDisabled()
    }
}

extension View {
    /// A button of a bar capsule (MacBar.button), grey when it is on (the inspector shown).
    func macBarButton(on: Bool = false) -> some View {
        frame(width: MacBar.button.width, height: MacBar.button.height).contentShape(.rect)
            .background(on ? Color.primary.opacity(0.12) : .clear, in: .capsule)
    }
}

/// No blurred edge under the toolbar on macOS 26, so what sits there stays sharp.
struct MacNoTopEdge: ViewModifier {
    func body(content: Content) -> some View {
        if #available(macOS 26.0, *) { content.scrollEdgeEffectHidden(true, for: .top) } else { content }
    }
}
#endif

#if os(macOS)
/// The sidebar button as a plain icon beside the traffic lights (MacUkoly, MacPoznamky), not the system's glass
/// circle: at the sidebar's top right while it is shown, after the traffic lights when it is hidden. ⌃⌘S still works.
struct MacSidebarButton: ViewModifier {
    @Binding var columns: NavigationSplitViewVisibility
    /// What the split view's columns are with the sidebar hidden: detail only with two columns, double with three.
    let hidden: NavigationSplitViewVisibility

    func body(content: Content) -> some View {
        content
            .toolbar(removing: .sidebarToggle)
            .overlay(alignment: .topLeading) {
                if columns == hidden { button.padding(.leading, 86).padding(.top, 13).ignoresSafeArea() }
            }
    }

    var button: some View {
        Button {
            withAnimation { columns = columns == hidden ? .all : hidden }
        } label: {
            Image(systemName: "sidebar.leading").font(.system(size: 15)).foregroundStyle(.secondary)
                .frame(width: 28, height: 24).contentShape(.rect)
        }
        .buttonStyle(.plain)
        .help(Text(columns == hidden ? "Show Sidebar" : "Hide Sidebar"))
        .accessibilityLabel(Text(columns == hidden ? "Show Sidebar" : "Hide Sidebar"))
    }
}

extension View {
    /// The plain sidebar button at the top right of a sidebar column (see MacSidebarButton).
    func macSidebarButton(columns: Binding<NavigationSplitViewVisibility>, hidden: NavigationSplitViewVisibility) -> some View {
        toolbar(removing: .sidebarToggle)
        .overlay(alignment: .topTrailing) {
            MacSidebarButton(columns: columns, hidden: hidden).button.padding(.trailing, 12).padding(.top, 13).ignoresSafeArea()
        }
    }
}
#endif
