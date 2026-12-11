import Foundation

/// Port of the `fractional-indexing` npm package (base62), which web and Android use for task order.
/// All clients must agree on every key, the pinned vectors in the tests come from the package.
public enum FractionalIndex {
    public enum Failure: Error, Equatable { case invalid(String) }

    private static let digits = Array("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz")
    private static let zero: Character = "0"
    private static let smallest = "A" + String(repeating: "0", count: 26)

    /// Order key between `a` and `b` (nil = open end). Throws on invalid or unordered input.
    public static func between(_ a: String?, _ b: String?) throws -> String {
        if let a { try validate(a) }
        if let b { try validate(b) }
        if let a, let b, !(a < b) { throw Failure.invalid("\(a) >= \(b)") }
        guard let a else {
            guard let b else { return "a0" }
            let ib = try integerPart(b)
            let fb = String(b.dropFirst(ib.count))
            if ib == smallest { return ib + (try midpoint("", fb)) }
            if ib < b { return ib }
            guard let d = decrement(ib) else { throw Failure.invalid("cannot decrement") }
            return d
        }
        guard let b else {
            let ia = try integerPart(a)
            let fa = String(a.dropFirst(ia.count))
            if let i = increment(ia) { return i }
            return ia + (try midpoint(fa, nil))
        }
        let ia = try integerPart(a)
        let fa = String(a.dropFirst(ia.count))
        let ib = try integerPart(b)
        let fb = String(b.dropFirst(ib.count))
        if ia == ib { return ia + (try midpoint(fa, fb)) }
        guard let i = increment(ia) else { throw Failure.invalid("cannot increment") }
        return i < b ? i : ia + (try midpoint(fa, nil))
    }

    private static func index(_ c: Character) -> Int { digits.firstIndex(of: c) ?? -1 }

    private static func midpoint(_ a: String, _ b: String?) throws -> String {
        if let b, !(a < b) { throw Failure.invalid("\(a) >= \(b)") }
        if a.last == zero || b?.last == zero { throw Failure.invalid("trailing zero") }
        let ac = Array(a)
        if let b {
            let bc = Array(b)
            var n = 0
            while n < bc.count && (n < ac.count ? ac[n] : zero) == bc[n] { n += 1 }
            if n > 0 {
                return String(bc[0..<n]) + (try midpoint(String(ac[min(n, ac.count)...]), String(bc[n...])))
            }
        }
        let da = ac.isEmpty ? 0 : index(ac[0])
        let db = b.map { index($0.first!) } ?? digits.count
        if db - da > 1 {
            let mid = Int((0.5 * Double(da + db)).rounded(.toNearestOrAwayFromZero))
            return String(digits[mid])
        }
        if let b, b.count > 1 { return String(b.prefix(1)) }
        return String(digits[da]) + (try midpoint(String(ac.dropFirst()), nil))
    }

    private static func intLength(_ head: Character) throws -> Int {
        guard let v = head.asciiValue else { throw Failure.invalid("invalid order key head: \(head)") }
        switch v {
        case 97...122: return Int(v) - 97 + 2   // a...z
        case 65...90: return 90 - Int(v) + 2    // A...Z
        default: throw Failure.invalid("invalid order key head: \(head)")
        }
    }

    private static func integerPart(_ key: String) throws -> String {
        guard let head = key.first else { throw Failure.invalid("empty order key") }
        let n = try intLength(head)
        guard n <= key.count else { throw Failure.invalid("invalid order key: \(key)") }
        return String(key.prefix(n))
    }

    private static func validate(_ key: String) throws {
        if key == smallest { throw Failure.invalid("invalid order key: \(key)") }
        let i = try integerPart(key)
        if key.dropFirst(i.count).last == zero { throw Failure.invalid("invalid order key: \(key)") }
    }

    private static func increment(_ x: String) -> String? {
        var head = x.first!
        var digs = Array(x.dropFirst())
        var carry = true
        var i = digs.count - 1
        while carry && i >= 0 {
            let d = index(digs[i]) + 1
            if d == digits.count { digs[i] = zero } else { digs[i] = digits[d]; carry = false }
            i -= 1
        }
        if carry {
            if head == "Z" { return "a0" }
            if head == "z" { return nil }
            head = Character(UnicodeScalar(head.asciiValue! + 1))
            if head > "a" { digs.append(zero) } else { digs.removeLast() }
        }
        return String(head) + String(digs)
    }

    private static func decrement(_ x: String) -> String? {
        var head = x.first!
        var digs = Array(x.dropFirst())
        var borrow = true
        var i = digs.count - 1
        while borrow && i >= 0 {
            let d = index(digs[i]) - 1
            if d == -1 { digs[i] = digits.last! } else { digs[i] = digits[d]; borrow = false }
            i -= 1
        }
        if borrow {
            if head == "a" { return "Z" + String(digits.last!) }
            if head == "A" { return nil }
            head = Character(UnicodeScalar(head.asciiValue! - 1))
            if head < "Z" { digs.append(digits.last!) } else { digs.removeLast() }
        }
        return String(head) + String(digs)
    }
}
