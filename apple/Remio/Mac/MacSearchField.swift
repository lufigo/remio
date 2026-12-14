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
        .padding(.horizontal, 10).frame(height: compact ? 30 : 30)
        // in the toolbar the glass is the capsule
        .background(compact ? Color.clear : Color.tertiaryFill.opacity(0.6), in: .capsule)
        .macGlass(compact)
        .padding(.horizontal, compact ? 0 : 12).padding(.bottom, compact ? 0 : 8)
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
        HStack(spacing: 8) {
            HStack(spacing: 2) {
                Button(action: add) { Image(systemName: "plus").frame(width: 28, height: 24).contentShape(.rect) }
                    .disabled(!canAdd)
                    .help(Text("New Task"))
                    .accessibilityLabel(Text("New Task"))
                Button { inspector.toggle() } label: {
                    Image(systemName: "sidebar.trailing")
                        .frame(width: 28, height: 24)
                        .background(inspector ? Color.primary.opacity(0.12) : .clear, in: .capsule)
                        .contentShape(.rect)
                }
                .help(Text("Inspector"))
                .accessibilityLabel(Text("Inspector"))
                .accessibilityAddTraits(inspector ? .isSelected : [])
            }
            .buttonStyle(.plain)
            .font(.system(size: 13, weight: .medium))
            .padding(3)
            .macGlass()
            MacSearchField(text: $query, prompt: Text("Find"), focused: focused, compact: true)
                .frame(width: 200)
        }
    }
}
#endif

#if os(macOS)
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
