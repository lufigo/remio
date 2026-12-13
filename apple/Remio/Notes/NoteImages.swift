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
