import Foundation
import Security

/// UUIDv7 (D-029): 48-bit unix ms, then random. Sortable by creation time.
public enum Uuid7 {
    public static func generate(
        now: Int64 = Int64(Date().timeIntervalSince1970 * 1000),
        random: (Int) -> [UInt8] = Uuid7.secureRandom
    ) -> String {
        var b = [UInt8](repeating: 0, count: 16)
        let r = random(10)
        for i in 0..<10 { b[6 + i] = r[i] }
        for i in 0..<6 { b[i] = UInt8((now >> (8 * (5 - i))) & 0xff) }
        b[6] = (b[6] & 0x0f) | 0x70
        b[8] = (b[8] & 0x3f) | 0x80
        let h = b.map { String(format: "%02x", $0) }.joined()
        let c = Array(h)
        return "\(String(c[0..<8]))-\(String(c[8..<12]))-\(String(c[12..<16]))-\(String(c[16..<20]))-\(String(c[20...]))"
    }

    public static func secureRandom(_ n: Int) -> [UInt8] {
        var bytes = [UInt8](repeating: 0, count: n)
        let ok = SecRandomCopyBytes(kSecRandomDefault, n, &bytes)
        precondition(ok == errSecSuccess, "SecRandomCopyBytes failed")
        return bytes
    }
}
