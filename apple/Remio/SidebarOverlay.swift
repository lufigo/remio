import SwiftUI

/// In a window too narrow for three columns (iPad in portrait) the sidebar lies over the list; picking a place in it
/// hides it again, as in Apple Notes and Reminders. Side by side (landscape) it stays, and comes back there.
private struct HidesOverlaySidebar<Value: Equatable>: ViewModifier {
    let value: Value
    @Binding var columns: NavigationSplitViewVisibility
    @Environment(\.horizontalSizeClass) private var sizeClass
    @State private var width: CGFloat = 0
    /// Hidden here, not by the person: a wide window (turned to landscape) shows it again.
    @State private var hid = false

    /// About the narrowest window that shows sidebar, list and detail next to each other.
    private static var threeColumns: CGFloat { 1100 }

    func body(content: Content) -> some View {
        content
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { w in
                width = w
                if hid, w >= Self.threeColumns {
                    hid = false
                    columns = .all
                }
            }
            .onChange(of: value) {
                if sizeClass == .regular, width > 0, width < Self.threeColumns, columns != .doubleColumn {
                    columns = .doubleColumn
                    hid = true
                }
            }
    }
}

extension View {
    func hidesOverlaySidebar<Value: Equatable>(on value: Value, columns: Binding<NavigationSplitViewVisibility>) -> some View {
        modifier(HidesOverlaySidebar(value: value, columns: columns))
    }
}
