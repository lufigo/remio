import SwiftUI

/// "✓ remio ⌄" at the top left: a click switches between Tasks and Notes (D-065, artifact IphonePrepinac,
/// IphoneSlozky, IpadPoznamky). Shown only while notes are enabled (Debug builds until the editor works);
/// otherwise the screen keeps its plain "remio" title.
struct AppSwitcher: ViewModifier {
    @Environment(AppModel.self) private var model
    /// The screen's own title when there is a switcher (Notes has a large "Notes", Tasks none).
    let title: LocalizedStringResource?

    func body(content: Content) -> some View {
        if AppModel.notesEnabled {
            @Bindable var model = model
            let base = content.toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Menu {
                        Picker(selection: $model.module) {
                            Label("Tasks", systemImage: "checkmark.circle").tag(AppModule.tasks)
                            Label("Notes", systemImage: "doc.text").tag(AppModule.notes)
                        } label: { Text("Switch app") }
                    } label: {
                        HStack(spacing: 6) {
                            BrandMark()
                            Text(verbatim: "remio").font(.headline).foregroundStyle(.primary)
                            Image(systemName: "chevron.down").font(.caption.weight(.bold)).foregroundStyle(.secondary)
                        }
                        .accessibilityElement(children: .ignore)
                        .accessibilityLabel(Text("Switch app"))
                        .accessibilityValue(Text(model.module == .notes ? "Notes" : "Tasks"))
                    }
                }
            }
            if let title {
                base.navigationTitle(Text(title)).navigationBarTitleDisplayMode(.large)
            } else {
                // Tasks: no title beside the switcher (IphoneSeznamy); an empty inline title keeps the search field in place.
                base.navigationTitle(Text(verbatim: "")).navigationBarTitleDisplayMode(.inline)
            }
        } else {
            content.navigationTitle("remio")
        }
    }
}

/// The remio mark: a white check on the blue square (as in the artifact).
struct BrandMark: View {
    @ScaledMetric(relativeTo: .headline) private var size: CGFloat = 24

    var body: some View {
        Image(systemName: "checkmark")
            .font(.system(size: size * 0.5, weight: .heavy))
            .foregroundStyle(.white)
            .frame(width: size, height: size)
            .background(Color(hex: "#0066cc"), in: .rect(cornerRadius: size * 0.28))
            .accessibilityHidden(true)
    }
}

extension View {
    func appSwitcher(title: LocalizedStringResource? = nil) -> some View { modifier(AppSwitcher(title: title)) }
}
