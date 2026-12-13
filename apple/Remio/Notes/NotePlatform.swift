import SwiftUI
#if canImport(UIKit)
import UIKit
typealias PFont = UIFont
typealias PColor = UIColor
typealias PImage = UIImage
#else
import AppKit
typealias PFont = NSFont
typealias PColor = NSColor
typealias PImage = NSImage
#endif

/// What the note editor's shared core (D-082) draws with, named once for UIKit and AppKit.
extension PColor {
    #if canImport(UIKit)
    nonisolated static var noteText: PColor { .label }
    nonisolated static var noteSecondary: PColor { .secondaryLabel }
    nonisolated static var noteTertiary: PColor { .tertiaryLabel }
    nonisolated static var noteFill: PColor { .secondarySystemFill }
    nonisolated static var noteSeparator: PColor { .separator }
    nonisolated static var noteAccent: PColor { .tintColor }
    #else
    nonisolated static var noteText: PColor { .labelColor }
    nonisolated static var noteSecondary: PColor { .secondaryLabelColor }
    nonisolated static var noteTertiary: PColor { .tertiaryLabelColor }
    nonisolated static var noteFill: PColor { .quaternaryLabelColor.withAlphaComponent(0.12) }
    nonisolated static var noteSeparator: PColor { .separatorColor }
    nonisolated static var noteAccent: PColor { .controlAccentColor }
    #endif

    /// `#rrggbb`, nil for anything else.
    convenience init?(hex: String) {
        guard hex.count == 7, hex.hasPrefix("#"), let v = Int(hex.dropFirst(), radix: 16) else { return nil }
        self.init(red: CGFloat((v >> 16) & 0xff) / 255, green: CGFloat((v >> 8) & 0xff) / 255, blue: CGFloat(v & 0xff) / 255, alpha: 1)
    }
}

extension PFont {
    /// The height of a line of this font.
    nonisolated var noteLineHeight: CGFloat {
        #if canImport(UIKit)
        lineHeight
        #else
        ceil(ascender - descender + leading)
        #endif
    }

    /// The same font with bold and italic added.
    nonisolated func adding(bold: Bool, italic: Bool) -> PFont {
        #if canImport(UIKit)
        var t = fontDescriptor.symbolicTraits
        if bold { t.insert(.traitBold) }
        if italic { t.insert(.traitItalic) }
        guard let d = fontDescriptor.withSymbolicTraits(t) else { return self }
        return UIFont(descriptor: d, size: pointSize)
        #else
        var t = fontDescriptor.symbolicTraits
        if bold { t.insert(.bold) }
        if italic { t.insert(.italic) }
        return NSFont(descriptor: fontDescriptor.withSymbolicTraits(t), size: pointSize) ?? self
        #endif
    }

    nonisolated var isBold: Bool {
        #if canImport(UIKit)
        fontDescriptor.symbolicTraits.contains(.traitBold)
        #else
        fontDescriptor.symbolicTraits.contains(.bold)
        #endif
    }

    nonisolated func withWeight(_ w: PFont.Weight) -> PFont {
        #if canImport(UIKit)
        UIFont(descriptor: fontDescriptor.addingAttributes([.traits: [UIFontDescriptor.TraitKey.weight: w]]), size: pointSize)
        #else
        NSFont(descriptor: fontDescriptor.addingAttributes([.traits: [NSFontDescriptor.TraitKey.weight: w]]), size: pointSize) ?? self
        #endif
    }
}

extension PImage {
    /// An SF Symbol in one colour, sized to a point size.
    nonisolated static func noteSymbol(_ name: String, pointSize: CGFloat, color: PColor) -> PImage? {
        #if canImport(UIKit)
        UIImage(systemName: name, withConfiguration: UIImage.SymbolConfiguration(pointSize: pointSize, weight: .regular))?
            .withTintColor(color, renderingMode: .alwaysOriginal)
        #else
        NSImage(systemSymbolName: name, accessibilityDescription: nil)?
            .withSymbolConfiguration(NSImage.SymbolConfiguration(pointSize: pointSize, weight: .regular)
                .applying(NSImage.SymbolConfiguration(paletteColors: [color])))
        #endif
    }

    /// JPEG bytes for an upload.
    nonisolated func noteJPEG(quality: CGFloat) -> Data? {
        #if canImport(UIKit)
        jpegData(compressionQuality: quality)
        #else
        guard let cg = cgImage(forProposedRect: nil, context: nil, hints: nil) else { return nil }
        return NSBitmapImageRep(cgImage: cg).representation(using: .jpeg, properties: [.compressionFactor: quality])
        #endif
    }
}

/// Drawing into a layout fragment's context, flipped like UIKit on both platforms.
enum NoteDraw {
    nonisolated static func push(_ ctx: CGContext) {
        #if canImport(UIKit)
        UIGraphicsPushContext(ctx)
        #else
        NSGraphicsContext.saveGraphicsState()
        NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: true)
        #endif
    }

    nonisolated static func pop() {
        #if canImport(UIKit)
        UIGraphicsPopContext()
        #else
        NSGraphicsContext.restoreGraphicsState()
        #endif
    }

    nonisolated static func fill(_ rect: CGRect, _ color: PColor, radius: CGFloat = 0) {
        guard let ctx = current else { return }
        ctx.setFillColor(color.cgColor)
        ctx.addPath(CGPath(roundedRect: rect, cornerWidth: min(radius, rect.width / 2), cornerHeight: min(radius, rect.height / 2), transform: nil))
        ctx.fillPath()
    }

    nonisolated static func stroke(_ rect: CGRect, _ color: PColor, radius: CGFloat, width: CGFloat) {
        guard let ctx = current else { return }
        ctx.setStrokeColor(color.cgColor)
        ctx.setLineWidth(width)
        ctx.addPath(CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil))
        ctx.strokePath()
    }

    /// An image in a box, clipped to rounded corners when `radius` is set.
    nonisolated static func image(_ img: PImage, in box: CGRect, radius: CGFloat = 0) {
        guard let ctx = current else { return }
        ctx.saveGState()
        if radius > 0 {
            ctx.addPath(CGPath(roundedRect: box, cornerWidth: radius, cornerHeight: radius, transform: nil))
            ctx.clip()
        }
        #if canImport(UIKit)
        img.draw(in: box)
        #else
        img.draw(in: box, from: .zero, operation: .sourceOver, fraction: 1, respectFlipped: true, hints: nil)
        #endif
        ctx.restoreGState()
    }

    nonisolated static var current: CGContext? {
        #if canImport(UIKit)
        UIGraphicsGetCurrentContext()
        #else
        NSGraphicsContext.current?.cgContext
        #endif
    }
}
