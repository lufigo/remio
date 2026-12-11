import Foundation

/// HLC `wallMs.counter.deviceTag`, ordered by (wall, counter, tag), the same as server, web and Android (D-028, SYNC.md).
public struct Hlc: Hashable, Sendable, CustomStringConvertible {
    public let wall: Int64
    public let counter: Int
    public let tag: String

    public init(wall: Int64, counter: Int, tag: String) {
        self.wall = wall
        self.counter = counter
        self.tag = tag
    }

    public static func parse(_ s: String) -> Hlc? {
        let parts = s.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 3,
              (1...15).contains(parts[0].count), parts[0].allSatisfy(\.isASCIIDigit), let wall = Int64(parts[0]),
              (1...6).contains(parts[1].count), parts[1].allSatisfy(\.isASCIIDigit), let counter = Int(parts[1]),
              (1...64).contains(parts[2].count), parts[2].allSatisfy({ $0.isASCIIAlnum || $0 == "-" })
        else { return nil }
        return Hlc(wall: wall, counter: counter, tag: String(parts[2]))
    }

    /// Unparsable values sort lowest, so a corrupt value never wins over a valid one.
    public static func compare(_ a: String, _ b: String) -> Int {
        switch (parse(a), parse(b)) {
        case (nil, nil): return 0
        case (nil, _): return -1
        case (_, nil): return 1
        case let (x?, y?):
            if x.wall != y.wall { return x.wall < y.wall ? -1 : 1 }
            if x.counter != y.counter { return x.counter < y.counter ? -1 : 1 }
            return x.tag == y.tag ? 0 : (x.tag < y.tag ? -1 : 1)
        }
    }

    public var description: String {
        let c = String(counter)
        return "\(wall).\(String(repeating: "0", count: max(0, 4 - c.count)))\(c).\(tag)"
    }
}

/// Clock of one device. `tag` must be unique per device (the device id), two devices sharing it could produce equal HLCs.
public final class HlcClock: @unchecked Sendable {
    private let tag: String
    private let now: @Sendable () -> Int64
    private let lock = NSLock()
    public private(set) var wall: Int64
    public private(set) var counter: Int

    public init(tag: String, wall: Int64 = 0, counter: Int = 0, now: @escaping @Sendable () -> Int64 = { Int64(Date().timeIntervalSince1970 * 1000) }) {
        self.tag = tag
        self.now = now
        self.wall = wall
        self.counter = counter
    }

    public func tick() -> String {
        lock.withLock {
            let t = now()
            if t > wall { wall = t; counter = 0 } else { counter += 1 }
            return Hlc(wall: wall, counter: counter, tag: tag).description
        }
    }

    /// Moves past any HLC seen from the server, so our next change wins over what we already saw.
    public func observe(_ remote: String) {
        guard let p = Hlc.parse(remote) else { return }
        lock.withLock {
            if p.wall > wall || (p.wall == wall && p.counter > counter) { wall = p.wall; counter = p.counter }
        }
    }
}

extension Character {
    var isASCIIDigit: Bool { isASCII && isNumber }
    var isASCIIAlnum: Bool { isASCII && (isLetter || isNumber) }
}
