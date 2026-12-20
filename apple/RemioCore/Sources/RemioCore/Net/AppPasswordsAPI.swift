import Foundation

// App passwords for calendar apps (CalDAV server, D-105). The password itself comes only once, in `NewAppPassword`,
// and the app never stores it.

public struct AppPassword: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var name: String
    public var createdAt: String
    public var lastUsedAt: String?
    enum CodingKeys: String, CodingKey { case id, name, createdAt = "created_at", lastUsedAt = "last_used_at" }
}

public struct AppPasswords: Codable, Hashable, Sendable {
    public var enabled: Bool
    public var username: String
    public var serverURL: String
    public var items: [AppPassword]
    enum CodingKeys: String, CodingKey { case enabled, username, serverURL = "server_url", items }
}

public struct NewAppPassword: Codable, Hashable, Sendable, Identifiable {
    public var id: String
    public var name: String
    public var password: String
    public var username: String
    public var serverURL: String
    enum CodingKeys: String, CodingKey { case id, name, password, username, serverURL = "server_url" }
}

/// A one-time link to an Apple configuration profile with the calendar account (D-106), valid for minutes.
public struct AppPasswordProfileLink: Codable, Hashable, Sendable {
    public var url: String
    public var expiresAt: String
    enum CodingKeys: String, CodingKey { case url, expiresAt = "expires_at" }
}

extension APIClient {
    public func appPasswords() async throws(APIError) -> AppPasswords { try await send("GET", "me/app-passwords") }

    public func createAppPassword(name: String) async throws(APIError) -> NewAppPassword {
        try await send("POST", "me/app-passwords", body: ["name": name])
    }

    public func appPasswordProfileLink(name: String) async throws(APIError) -> AppPasswordProfileLink {
        try await send("POST", "me/app-passwords/profile", body: ["name": name])
    }

    public func revokeAppPassword(_ id: String) async throws(APIError) {
        // never put an id that is not a UUID into a request path
        guard UUID(uuidString: id) != nil else { throw .server(status: 400, code: "bad_id") }
        let _: Empty = try await send("DELETE", "me/app-passwords/\(id)")
    }
}
