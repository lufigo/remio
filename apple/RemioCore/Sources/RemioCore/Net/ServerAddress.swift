import Foundation

/// The address of a remio server as the user types it. Only HTTPS (D-022); plain HTTP is allowed only to this
/// machine and only when the caller says so (Debug builds, to test against a local server).
public enum ServerAddress {
    public enum Problem: Error, Equatable { case empty, notHTTPS, invalid }

    public static let localHosts: Set<String> = ["localhost", "127.0.0.1", "::1"]

    /// `remio.example.cz` → `https://remio.example.cz`. Keeps a path (a server under a sub-path), drops a trailing slash.
    public static func normalize(_ input: String, allowLocalHTTP: Bool = false) throws(Problem) -> URL {
        var s = input.trimmingCharacters(in: .whitespacesAndNewlines)
        while s.hasSuffix("/") { s.removeLast() }
        guard !s.isEmpty else { throw .empty }
        if !s.contains("://") { s = "https://" + s }
        guard !s.contains(where: \.isWhitespace),
              let c = URLComponents(string: s), let scheme = c.scheme?.lowercased(),
              let host = c.host, !host.isEmpty, c.query == nil, c.fragment == nil, c.user == nil
        else { throw .invalid }
        switch scheme {
        case "https": break
        case "http" where allowLocalHTTP && localHosts.contains(host.lowercased()): break
        case "http": throw .notHTTPS
        default: throw .invalid
        }
        guard let url = c.url else { throw .invalid }
        return url
    }

    /// `https://remio.example.cz` → `remio.example.cz` for display.
    public static func display(_ url: URL) -> String {
        var s = url.absoluteString
        for p in ["https://", "http://"] where s.hasPrefix(p) { s.removeFirst(p.count) }
        return s
    }
}
