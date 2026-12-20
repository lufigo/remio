import SwiftUI

/// "✓ remio ⌄" at the top left: a click switches between Tasks, Notes and Calendar (D-065, artifact IphonePrepinac,
/// IphoneSlozky, IpadPoznamky). Shown only while notes are enabled (Debug builds until the editor works);
/// otherwise the screen keeps its plain "remio" title.
struct AppSwitcher: ViewModifier {
    @Environment(AppModel.self) private var model
    /// The screen's own title when there is a switcher (Notes has a large "Notes", Tasks none).
    let title: LocalizedStringResource?

    func body(content: Content) -> some View {
        if AppModel.notesEnabled {
            #if os(macOS)
            // the Mac: at the top of the sidebar under the window buttons, not in the toolbar (MacUkoly, MacPoznamky)
            content
                // rows of 13 points as in the design (MacUkoly, MacPoznamky), whatever size the system sidebar has
                .environment(\.sidebarRowSize, .medium)
                .safeAreaInset(edge: .top, spacing: 0) {
                    MacAppSwitcher()
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, 10).padding(.top, 2).padding(.bottom, 8)
                }
            #else
            let base = content.toolbar {
                ToolbarItem(placement: .leadingBar) { switcher }
            }
            if let title {
                base.navigationTitle(Text(title)).titleMode(.large)
            } else {
                // Tasks: no title beside the switcher (IphoneSeznamy); an empty inline title keeps the search field in place.
                base.navigationTitle(Text(verbatim: "")).titleMode(.inline)
            }
            #endif
        } else {
            content.navigationTitle("remio")
        }
    }
}

/// The remio mark: a white check on the blue square (as in the artifact).
struct BrandMark: View {
    @ScaledMetric private var size: CGFloat

    init(size: CGFloat = 24) { _size = ScaledMetric(wrappedValue: size, relativeTo: .headline) }

    var body: some View {
        Image(systemName: "checkmark")
            .font(.system(size: size * 0.5, weight: .heavy))
            .foregroundStyle(.white)
            .frame(width: size, height: size)
            .background(Color(hex: "#0066cc"), in: .rect(cornerRadius: size * 0.28))
            .accessibilityHidden(true)
    }
}

extension AppSwitcher {
    private var switcher: some View {
        @Bindable var model = model
        return Menu {
            // inline: the two apps straight in the menu, not in a "Switch app" submenu (the Mac makes one otherwise)
            Picker(selection: $model.module) {
                Label("Tasks", systemImage: "checkmark.circle").tag(AppModule.tasks)
                Label("Notes", systemImage: "doc.text").tag(AppModule.notes)
                Label("Calendar", systemImage: "calendar").tag(AppModule.calendar)
            } label: { Text("Switch app") }
            .pickerStyle(.inline)
            .labelsHidden()
        } label: {
            HStack(spacing: 8) {
                BrandMark()
                Text(verbatim: "remio").font(.headline).foregroundStyle(.primary)
                Image(systemName: "chevron.down").font(.caption.weight(.bold)).foregroundStyle(.secondary)
            }
            .contentShape(.rect)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text("Switch app"))
            .accessibilityValue(Text(model.module.title))
        }
    }
}

#if os(macOS)
/// The Mac's switcher (MacPrepinac): "✓ remio ⌄" at the top of the sidebar, a click opens a panel with the two apps,
/// each with its colour, what waits there and its shortcut, the current one ticked. As the web's switcher.
private struct MacAppSwitcher: View {
    @Environment(AppModel.self) private var model
    @State private var open = false

    var body: some View {
        Button { open.toggle() } label: {
            HStack(spacing: 7) {
                BrandMark(size: 24)
                Text(verbatim: "remio").font(.title2.weight(.bold)).foregroundStyle(.primary)
                Image(systemName: "chevron.down").font(.callout.weight(.bold)).foregroundStyle(.secondary)
            }
            .padding(.horizontal, 6).padding(.vertical, 4)
            .background(open ? Color.primary.opacity(0.08) : .clear, in: .rect(cornerRadius: 8))
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text("Switch app"))
        .accessibilityValue(Text(model.module.title))
        // pointing at the chevron, so the panel opens under the button and not past the window's left edge
        .popover(isPresented: $open, attachmentAnchor: .point(.bottomTrailing), arrowEdge: .bottom) {
            VStack(spacing: 2) {
                row(.tasks, title: "Tasks", symbol: "checkmark", color: Color(hex: "#0066cc"),
                    detail: Text("\(model.library.count(.today)) today"), keys: "⌥⌘1")
                row(.notes, title: "Notes", symbol: "doc.text.fill", color: Color(hex: "#c46f00"),
                    detail: Text("\(model.notes?.mentions.count ?? 0) mentions"), keys: "⌥⌘2")
                row(.calendar, title: "Calendar", symbol: "calendar", color: calendarColor,
                    detail: Text("\(model.cal.calendars.count) calendars"), keys: "⌥⌘3")
            }
            .padding(6)
            .frame(width: 240)
            .focusEffectDisabled()
        }
    }

    private func row(_ module: AppModule, title: LocalizedStringResource, symbol: String, color: Color, detail: Text, keys: String) -> some View {
        let on = model.module == module
        return Button {
            model.module = module
            open = false
        } label: {
            HStack(spacing: 10) {
                Image(systemName: symbol)
                    .font(.system(size: 13, weight: .bold)).foregroundStyle(.white)
                    .frame(width: 26, height: 26)
                    .background(color, in: .rect(cornerRadius: 7))
                VStack(alignment: .leading, spacing: 1) {
                    Text(title).font(.body.weight(.semibold))
                    (detail + Text(verbatim: " · " + keys)).font(.caption).foregroundStyle(.secondary)
                }
                Spacer(minLength: 0)
                if on { Image(systemName: "checkmark").font(.body.weight(.semibold)).foregroundStyle(Color(hex: "#0066cc")) }
            }
            .padding(.horizontal, 8).frame(height: 44)
            .background(on ? Color.primary.opacity(0.07) : .clear, in: .rect(cornerRadius: 9))
            .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(on ? .isSelected : [])
    }
}
#endif

extension View {
    func appSwitcher(title: LocalizedStringResource? = nil) -> some View { modifier(AppSwitcher(title: title)) }
}
