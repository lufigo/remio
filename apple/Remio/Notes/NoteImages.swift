import ImageIO
import RemioCore
import SwiftUI

/// Decoded images of notes by file id, the last 40 in memory. Images are decoded downsampled (at most 1600 pixels
/// on the long side), so a big photo costs a few MB, not its full size.
nonisolated final class NoteImages: @unchecked Sendable {
    static let shared = NoteImages()
    private let lock = NSLock()
    private var images: [String: PImage] = [:]
    private var order: [String] = []

    func image(_ id: String) -> PImage? { lock.withLock { images[id] } }

    /// Images that came from the network just now and are being revealed: when each started.
    private var revealing: [String: Date] = [:]
    static let revealTime: TimeInterval = 0.45

    /// How far an image is revealed, 0 to 1 eased out: the editor draws it through a mask that moves down
    /// (Motion.swift), so a picture arriving late does not pop in. Shown at once when not revealing.
    func reveal(_ id: String) -> CGFloat {
        lock.withLock {
            guard let start = revealing[id] else { return 1 }
            let t = min(Date().timeIntervalSince(start) / Self.revealTime, 1)
            if t >= 1 { revealing[id] = nil }
            return 1 - pow(1 - t, 3)
        }
    }

    /// Starts revealing an image that was just loaded, unless Reduce Motion is on.
    func startReveal(_ id: String) {
        #if canImport(UIKit)
        let reduce = UIAccessibility.isReduceMotionEnabled
        #else
        let reduce = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        #endif
        guard !reduce else { return }
        lock.withLock { revealing[id] = Date() }
    }

    func put(_ id: String, _ image: PImage) {
        lock.withLock {
            images[id] = image
            order.removeAll { $0 == id }
            order.append(id)
            while order.count > 40 { images[order.removeFirst()] = nil }
        }
    }

    static func decode(_ data: Data, maxPixels: Int = 1600) -> PImage? {
        guard let src = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary) else { return nil }
        let opts: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixels,
            kCGImageSourceShouldCacheImmediately: true,
        ]
        guard let cg = CGImageSourceCreateThumbnailAtIndex(src, 0, opts as CFDictionary) else { return nil }
        #if canImport(UIKit)
        return UIImage(cgImage: cg)
        #else
        return NSImage(cgImage: cg, size: NSSize(width: cg.width, height: cg.height))
        #endif
    }
}

/// Checklist lines just ticked in the editor: when each tick started. The renderer pops the check and draws a ring
/// pulsing out of it for `time` (Motion.swift, as `CheckCircle` does for tasks); Reduce Motion skips it.
nonisolated final class NotePulse: @unchecked Sendable {
    static let shared = NotePulse()
    static let time: TimeInterval = 0.5
    private let lock = NSLock()
    private var started: [[Int]: Date] = [:]

    /// 0 to 1 while the item pulses, nil when it does not.
    func progress(_ item: [Int]) -> CGFloat? {
        lock.withLock {
            guard let start = started[item] else { return nil }
            let t = Date().timeIntervalSince(start) / Self.time
            if t >= 1 { started[item] = nil; return nil }
            return CGFloat(t)
        }
    }

    /// Starts the pulse; false when Reduce Motion is on.
    func start(_ item: [Int]) -> Bool {
        #if canImport(UIKit)
        let reduce = UIAccessibility.isReduceMotionEnabled
        #else
        let reduce = NSWorkspace.shared.accessibilityDisplayShouldReduceMotion
        #endif
        guard !reduce else { return false }
        lock.withLock { started[item] = Date() }
        return true
    }
}
