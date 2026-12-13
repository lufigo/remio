import SwiftUI

/// Column widths the user dragged to, kept between launches and module switches (Mac). The saved width is the
/// column's starting width; it is read once when the view appears and written while the column changes, so a drag
/// does not feed back into the layout.
enum ColumnWidth {
    static func saved(_ key: String, _ fallback: CGFloat, _ range: ClosedRange<CGFloat>) -> CGFloat {
        let w = UserDefaults.standard.double(forKey: "columnWidth." + key)
        return w > 0 ? min(max(CGFloat(w), range.lowerBound), range.upperBound) : fallback
    }

    static func save(_ key: String, _ width: CGFloat, _ range: ClosedRange<CGFloat>) {
        // a hidden or collapsing column reports widths outside its range: those are not the user's choice
        guard range.contains(width) else { return }
        UserDefaults.standard.set(Double(width.rounded()), forKey: "columnWidth." + key)
    }
}

private struct RememberedColumn: ViewModifier {
    let key: String
    let range: ClosedRange<CGFloat>
    let inspector: Bool
    @State private var start: CGFloat

    init(key: String, min: CGFloat, ideal: CGFloat, max: CGFloat, inspector: Bool) {
        self.key = key
        range = min...max
        self.inspector = inspector
        _start = State(initialValue: ColumnWidth.saved(key, ideal, min...max))
    }

    func body(content: Content) -> some View {
        Group {
            if inspector {
                content.inspectorColumnWidth(min: range.lowerBound, ideal: start, max: range.upperBound)
            } else {
                content.navigationSplitViewColumnWidth(min: range.lowerBound, ideal: start, max: range.upperBound)
            }
        }
        #if os(macOS)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { ColumnWidth.save(key, $0, range) }
        #endif
    }
}

extension View {
    /// `navigationSplitViewColumnWidth` that starts at the width the user last left the column at (Mac).
    func rememberedColumnWidth(_ key: String, min: CGFloat, ideal: CGFloat, max: CGFloat) -> some View {
        modifier(RememberedColumn(key: key, min: min, ideal: ideal, max: max, inspector: false))
    }

    /// `inspectorColumnWidth` that starts at the width the user last left the inspector at (Mac).
    func rememberedInspectorWidth(_ key: String, min: CGFloat, ideal: CGFloat, max: CGFloat) -> some View {
        modifier(RememberedColumn(key: key, min: min, ideal: ideal, max: max, inspector: true))
    }
}

#if os(macOS)
import AppKit

/// Puts the split view's dividers where the saved column widths say, once the module's split view is in the window.
/// Tasks and Notes swap split views in one window and the system restored one's divider positions into the other,
/// below the columns' minimums; its own saving is turned off and the widths come from `ColumnWidth` instead.
struct MacSplitWidths: NSViewRepresentable {
    /// The width of each leading column, sidebar first, from `ColumnWidth.saved`.
    let widths: [CGFloat]

    func makeNSView(context: Context) -> NSView { Probe(widths: widths) }
    func updateNSView(_ view: NSView, context: Context) {}

    final class Probe: NSView {
        let widths: [CGFloat]
        init(widths: [CGFloat]) {
            self.widths = widths
            super.init(frame: .zero)
        }
        required init?(coder: NSCoder) { nil }

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            guard window != nil else { return }
            DispatchQueue.main.async { [weak self] in self?.apply() }
        }

        private func apply() {
            var v = superview
            while let s = v, !(s is NSSplitView && (s as! NSSplitView).arrangedSubviews.count > widths.count) { v = s.superview }
            guard let split = v as? NSSplitView, split.isVertical else { return }
            split.autosaveName = nil
            var x: CGFloat = 0
            for (i, w) in widths.enumerated() {
                x += w
                split.setPosition(x, ofDividerAt: i)
                x += split.dividerThickness
            }
        }
    }
}
#endif
