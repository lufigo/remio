import CryptoKit
import Foundation

/// OIDC authorization code flow with PKCE (D-017), for the "Sign in with …" button (D-075).
public struct OIDCRequest: Sendable {
    public let url: URL
    public let verifier: String
    public let state: String
    public let redirectURI: String

    /// The redirect registered at the provider. ASWebAuthenticationSession catches the `cz.remio.app` scheme.
    public static let redirectURI = "cz.remio.app:/oauth"
    public static let callbackScheme = "cz.remio.app"

    /// Reads the provider's discovery document and builds the authorization URL.
    public static func make(_ cfg: OIDCConfig, session: URLSession = .shared) async throws -> OIDCRequest {
        struct Discovery: Decodable {
            var authorizationEndpoint: URL
            enum CodingKeys: String, CodingKey { case authorizationEndpoint = "authorization_endpoint" }
        }
        var issuer = cfg.issuer
        while issuer.hasSuffix("/") { issuer.removeLast() }
        guard let wellKnown = URL(string: issuer + "/.well-known/openid-configuration") else { throw URLError(.badURL) }
        let (data, _) = try await session.data(from: wellKnown)
        let d = try JSONDecoder().decode(Discovery.self, from: data)
        guard d.authorizationEndpoint.scheme == "https" else { throw URLError(.secureConnectionFailed) }
        return build(endpoint: d.authorizationEndpoint, cfg: cfg)
    }

    static func build(endpoint: URL, cfg: OIDCConfig, verifier: String = randomURLSafe(32), state: String = randomURLSafe(16)) -> OIDCRequest {
        var c = URLComponents(url: endpoint, resolvingAgainstBaseURL: false)!
        let scopes = cfg.scopes.isEmpty ? ["openid", "profile", "email"] : cfg.scopes
        c.queryItems = (c.queryItems ?? []) + [
            URLQueryItem(name: "response_type", value: "code"),
            URLQueryItem(name: "client_id", value: cfg.clientId),
            URLQueryItem(name: "redirect_uri", value: redirectURI),
            URLQueryItem(name: "scope", value: scopes.joined(separator: " ")),
            URLQueryItem(name: "state", value: state),
            URLQueryItem(name: "code_challenge", value: challenge(verifier)),
            URLQueryItem(name: "code_challenge_method", value: "S256"),
        ]
        return OIDCRequest(url: c.url!, verifier: verifier, state: state, redirectURI: redirectURI)
    }

    /// The code from the callback URL, nil when the state does not match or the provider refused.
    public func code(from callback: URL) -> String? {
        let items = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems ?? []
        guard items.first(where: { $0.name == "state" })?.value == state else { return nil }
        return items.first(where: { $0.name == "code" })?.value
    }

    static func challenge(_ verifier: String) -> String {
        base64URL(Data(SHA256.hash(data: Data(verifier.utf8))))
    }

    static func randomURLSafe(_ bytes: Int) -> String { base64URL(Data(Uuid7.secureRandom(bytes))) }

    static func base64URL(_ d: Data) -> String {
        d.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
}
