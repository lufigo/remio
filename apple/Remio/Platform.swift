import SwiftUI
#if canImport(UIKit)
import UIKit
#else
import AppKit
#endif

/// One name for what iOS and the Mac spell differently (D-066: one target for both). On iOS each does exactly what the
/// iOS modifier did; on the Mac it does the nearest native thing, or nothing where the Mac has no such idea.

enum TitleMode { case inline, large }
enum KeyboardKind { case email, url, text, decimal }
enum Capitalization { case never, words, sentences }

extension View {
    /// The navigation bar's title size; the Mac has one title in its window toolbar.
    @ViewBuilder func titleMode(_ mode: TitleMode) -> some View {
        #if os(iOS)
        toolbarTitleDisplayMode(mode == .inline ? .inline : .large)
        #else
        self
        #endif
    }

    /// The on-screen keyboard for a field; a Mac types on its own keyboard.
    @ViewBuilder func keyboard(_ kind: KeyboardKind) -> some View {
        #if os(iOS)
        switch kind {
        case .email: keyboardType(.emailAddress)
        case .url: keyboardType(.URL)
        case .text: keyboardType(.default)
        case .decimal: keyboardType(.decimalPad)
        }
        #else
        self
        #endif
    }

    /// Automatic capitals in a field; the Mac does not add them.
    @ViewBuilder func capitalization(_ c: Capitalization) -> some View {
        #if os(iOS)
        textInputAutocapitalization(c == .never ? .never : c == .words ? .words : .sentences)
        #else
        self
        #endif
    }

    /// A sheet's size on the Mac, where a sheet is only as big as its content and a list in it would collapse; iOS
    /// sizes sheets itself.
    @ViewBuilder func macSheet(width: CGFloat = 440, height: CGFloat = 520) -> some View {
        #if os(macOS)
        frame(minWidth: width, idealWidth: width, minHeight: height * 0.6, idealHeight: height)
        #else
        self
        #endif
    }

    /// A list of grouped cards on iOS, an inset list on the Mac.
    @ViewBuilder func groupedList() -> some View {
        #if os(iOS)
        listStyle(.insetGrouped)
        #else
        listStyle(.inset)
        #endif
    }
}

extension ToolbarItemPlacement {
    /// Top left: the navigation bar on iOS, the start of the window toolbar on the Mac.
    static var leadingBar: Self {
        #if os(iOS)
        .topBarLeading
        #else
        .navigation
        #endif
    }

    /// Top right: the navigation bar on iOS, the window toolbar on the Mac.
    static var trailingBar: Self {
        #if os(iOS)
        .topBarTrailing
        #else
        .primaryAction
        #endif
    }

    /// The bottom bar on iOS; the Mac has none, the item goes into the window toolbar.
    static var bottom: Self {
        #if os(iOS)
        .bottomBar
        #else
        .automatic
        #endif
    }
}

extension SearchFieldPlacement {
    /// A search field always on screen: the navigation bar's drawer on iOS, the window toolbar on the Mac.
    static var alwaysShown: Self {
        #if os(iOS)
        .navigationBarDrawer(displayMode: .always)
        #else
        .toolbar
        #endif
    }
}

extension Color {
    #if os(iOS)
    static let groupedBackground = Color(.systemGroupedBackground)
    static let secondaryGroupedBackground = Color(.secondarySystemGroupedBackground)
    static let separatorLine = Color(.separator)
    static let tertiaryFill = Color(.tertiarySystemFill)
    static let pageBackground = Color(.systemBackground)
    #else
    static let groupedBackground = Color(nsColor: .windowBackgroundColor)
    static let secondaryGroupedBackground = Color(nsColor: .controlBackgroundColor)
    static let separatorLine = Color(nsColor: .separatorColor)
    static let tertiaryFill = Color(nsColor: .quaternaryLabelColor)
    static let pageBackground = Color(nsColor: .textBackgroundColor)
    #endif

    /// One colour for light and another for dark mode.
    static func adaptive(light: String, dark: String) -> Color {
        #if os(iOS)
        let l = UIColor(Color(hex: light)), d = UIColor(Color(hex: dark))
        return Color(UIColor { $0.userInterfaceStyle == .dark ? d : l })
        #else
        let l = NSColor(Color(hex: light)), d = NSColor(Color(hex: dark))
        return Color(NSColor(name: nil) { $0.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? d : l })
        #endif
    }

    /// Smart list tiles: white cards in light mode, a lighter grey than the panel in dark mode.
    #if os(iOS)
    static let tile = Color(UIColor { $0.userInterfaceStyle == .dark ? .tertiarySystemBackground : .secondarySystemGroupedBackground })
    #else
    static let tile = Color(nsColor: .controlBackgroundColor)
    #endif
}

/// True on the Mac, for small layout differences that do not need their own view.
#if os(macOS)
let platformMac = true
#else
let platformMac = false
#endif
