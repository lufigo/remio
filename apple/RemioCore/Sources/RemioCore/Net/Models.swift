import Foundation

public struct OIDCConfig: Codable, Hashable, Sendable {
    public var name: String
    public var issuer: String
    public var clientId: String
    public var scopes: [String]

    enum CodingKeys: String, CodingKey { case name, issuer, clientId = "client_id", scopes }

    public init(name: String, issuer: String, clientId: String, scopes: [String]) {
        self.name = name; self.issuer = issuer; self.clientId = clientId; self.scopes = scopes
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = try c.decodeIfPresent(String.self, forKey: .name) ?? "SSO"
        issuer = try c.decode(String.self, forKey: .issuer)
        clientId = try c.decode(String.self, forKey: .clientId)
        scopes = try c.decodeIfPresent([String].self, forKey: .scopes) ?? []
    }
}

/// How to sign in to a server (D-075). Servers before local accounts send only the top-level issuer, client_id and
/// scopes: they have OIDC and nothing else.
public struct AuthConfig: Codable, Hashable, Sendable {
    public var oidc: OIDCConfig?
    public var local: Bool
    public var registration: Bool
    public var mail: Bool
    public var setup: Bool
    var issuer: String?
    var clientId: String?
    var scopes: [String]

    enum CodingKeys: String, CodingKey { case oidc, local, registration, mail, setup, issuer, clientId = "client_id", scopes }

    public init(oidc: OIDCConfig? = nil, local: Bool = true, registration: Bool = false, mail: Bool = false, setup: Bool = false) {
        self.oidc = oidc; self.local = local; self.registration = registration; self.mail = mail; self.setup = setup
        issuer = nil; clientId = nil; scopes = []
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        oidc = try c.decodeIfPresent(OIDCConfig.self, forKey: .oidc)
        local = try c.decodeIfPresent(Bool.self, forKey: .local) ?? false
        registration = try c.decodeIfPresent(Bool.self, forKey: .registration) ?? false
        mail = try c.decodeIfPresent(Bool.self, forKey: .mail) ?? false
        setup = try c.decodeIfPresent(Bool.self, forKey: .setup) ?? false
        issuer = try c.decodeIfPresent(String.self, forKey: .issuer)
        clientId = try c.decodeIfPresent(String.self, forKey: .clientId)
        scopes = try c.decodeIfPresent([String].self, forKey: .scopes) ?? []
    }

    /// The OIDC provider for the "Sign in with …" button, if the server has one.
    public var provider: OIDCConfig? {
        if let oidc { return oidc }
        if let issuer, let clientId { return OIDCConfig(name: "PocketID", issuer: issuer, clientId: clientId, scopes: scopes) }
        return nil
    }
}

public struct Health: Codable, Sendable { public var version: String? }

public struct DeviceInfo: Codable, Hashable, Sendable {
    public var name: String
    public var platform: String
    public var appVersion: String

    enum CodingKeys: String, CodingKey { case name, platform, appVersion = "app_version" }

    public init(name: String, platform: String, appVersion: String) {
        self.name = name; self.platform = platform; self.appVersion = appVersion
    }
}

public struct TokenResponse: Codable, Sendable {
    public var accessToken: String?
    public var refreshToken: String?
    public var expiresIn: Int?
    public var deviceId: String?
    public var serverHlc: String?
    /// `verify_email` when registration waits for the link in the email (202).
    public var status: String?

    enum CodingKeys: String, CodingKey {
        case accessToken = "access_token", refreshToken = "refresh_token", expiresIn = "expires_in"
        case deviceId = "device_id", serverHlc = "server_hlc", status
    }
}

public struct Prefs: Codable, Hashable, Sendable {
    public var allDayTime: String?
    public var notifyAssigned: Bool?
    public var locale: String?
    enum CodingKeys: String, CodingKey { case allDayTime = "all_day_time", notifyAssigned = "notify_assigned", locale }
}

public struct Me: Codable, Hashable, Sendable {
    public var id: String
    public var displayName: String
    public var role: String
    public var deviceId: String?
    public var prefs: Prefs?
    public var email: String?
    public var hasPassword: Bool
    /// The account has an OIDC identity (its name comes from the provider). Older servers know only OIDC.
    public var oidc: Bool

    enum CodingKeys: String, CodingKey {
        case id, displayName = "display_name", role, deviceId = "device_id", prefs, email, hasPassword = "has_password", oidc
    }

    public init(id: String, displayName: String, role: String = "user", email: String? = nil, hasPassword: Bool = false, oidc: Bool = false) {
        self.id = id; self.displayName = displayName; self.role = role; self.email = email; self.hasPassword = hasPassword; self.oidc = oidc
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        displayName = try c.decodeIfPresent(String.self, forKey: .displayName) ?? ""
        role = try c.decodeIfPresent(String.self, forKey: .role) ?? "user"
        deviceId = try c.decodeIfPresent(String.self, forKey: .deviceId)
        prefs = try c.decodeIfPresent(Prefs.self, forKey: .prefs)
        email = try c.decodeIfPresent(String.self, forKey: .email)
        hasPassword = try c.decodeIfPresent(Bool.self, forKey: .hasPassword) ?? false
        oidc = try c.decodeIfPresent(Bool.self, forKey: .oidc) ?? true
    }
}

struct ErrorBody: Decodable { var code: String? }
