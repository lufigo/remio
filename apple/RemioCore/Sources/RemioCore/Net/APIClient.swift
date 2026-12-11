import Foundation

public enum APIError: Error, Equatable, Sendable {
    /// The server answered with an error `code` (`invalid_credentials`, `email_taken`…), `rate` for 429.
    case server(status: Int, code: String)
    /// No answer: offline, DNS, TLS, timeout.
    case network(String)
    /// An answer we could not read.
    case decoding(String)
    /// The session is gone (refresh token rejected): sign in again.
    case signedOut

    public var code: String? {
        switch self {
        case .server(_, let code): code
        case .signedOut: "signed_out"
        default: nil
        }
    }
}

/// REST client of one remio server (`<server>/api/v1/`), written by hand after `api/openapi.yaml` (D-066).
/// Refreshes the access token once on 401, one refresh at a time: a second use of a rotated refresh token
/// would revoke the device (SERVER.md).
public actor APIClient {
    public nonisolated let server: URL
    let session: URLSession
    let tokens: TokenStore
    private var refreshing: Task<Bool, Never>?
    private let onSignedOut: @Sendable () -> Void

    public init(server: URL, tokens: TokenStore, session: URLSession = .shared, onSignedOut: @escaping @Sendable () -> Void = {}) {
        self.server = server
        self.tokens = tokens
        self.session = session
        self.onSignedOut = onSignedOut
    }

    // MARK: endpoints

    public func health() async throws(APIError) -> Health { try await send("GET", "health", auth: false) }
    public func authConfig() async throws(APIError) -> AuthConfig { try await send("GET", "auth/config", auth: false) }

    /// E-mail and password (D-075). Stores the tokens of the new device.
    @discardableResult
    public func login(email: String, password: String, device: DeviceInfo) async throws(APIError) -> TokenResponse {
        struct Body: Encodable { var email: String; var password: String; var device: DeviceInfo }
        let t: TokenResponse = try await send("POST", "auth/login", body: Body(email: email, password: password, device: device), auth: false)
        try keep(t)
        return t
    }

    public enum Registration: Sendable, Equatable { case signedIn, verifyEmail }

    /// 200 signs in like login, 202 means the account waits for the link in the email.
    public func register(name: String, email: String, password: String, device: DeviceInfo) async throws(APIError) -> Registration {
        struct Body: Encodable { var name: String; var email: String; var password: String; var device: DeviceInfo }
        let t: TokenResponse = try await send("POST", "auth/register", body: Body(name: name, email: email, password: password, device: device), auth: false)
        if t.accessToken == nil { return .verifyEmail }
        try keep(t)
        return .signedIn
    }

    /// OIDC (D-017): the authorization code from the provider, exchanged for remio tokens.
    @discardableResult
    public func exchange(code: String, verifier: String, redirectURI: String, device: DeviceInfo) async throws(APIError) -> TokenResponse {
        struct Body: Encodable {
            var code: String; var codeVerifier: String; var redirectUri: String; var device: DeviceInfo
            enum CodingKeys: String, CodingKey { case code, codeVerifier = "code_verifier", redirectUri = "redirect_uri", device }
        }
        let t: TokenResponse = try await send("POST", "auth/token", body: Body(code: code, codeVerifier: verifier, redirectUri: redirectURI, device: device), auth: false)
        try keep(t)
        return t
    }

    /// Always 202 (never tells whether the account exists). Returns false when the server sends no e-mails.
    public func forgotPassword(email: String) async throws(APIError) -> Bool {
        struct R: Decodable { var mail: Bool? }
        let r: R = try await send("POST", "auth/password/forgot", body: ["email": email], auth: false)
        return r.mail ?? false
    }

    public func resendVerification(email: String) async throws(APIError) {
        let _: Empty = try await send("POST", "auth/verify/resend", body: ["email": email], auth: false)
    }

    public func me() async throws(APIError) -> Me { try await send("GET", "me") }

    public func changePassword(current: String?, new: String) async throws(APIError) {
        struct Body: Encodable {
            var current: String?; var new: String
            enum CodingKeys: String, CodingKey { case current = "current_password", new = "new_password" }
        }
        let _: Empty = try await send("POST", "me/password", body: Body(current: current, new: new))
    }

    /// Tells the server where to send silent pushes for this device (APNs device token in hex).
    public func registerPush(deviceId: String, token: String) async throws(APIError) {
        guard UUID(uuidString: deviceId) != nil else { throw .server(status: 400, code: "bad_id") } // never put an unchecked id in a path
        let _: Empty = try await send("PUT", "me/devices/\(deviceId)/push-token", body: ["provider": "apns", "token": token])
    }

    /// Signs this device out on the server (best effort) and forgets the tokens.
    public func logout() async {
        do { let _: Empty = try await send("POST", "auth/logout") } catch {}
        tokens.save(nil)
    }

    public var isSignedIn: Bool { tokens.load() != nil }

    // MARK: plumbing

    struct Empty: Decodable {}

    /// `<server>/api/v1/<path>?<query>`, joined by hand: `appending(path:)` after a path ending in `/` doubled the slash.
    func endpoint(_ path: String, query: [URLQueryItem] = []) -> URL {
        var c = URLComponents(url: server, resolvingAgainstBaseURL: false)!
        let prefix = c.path.hasSuffix("/") ? String(c.path.dropLast()) : c.path
        c.path = prefix + "/api/v1/" + path
        c.queryItems = query.isEmpty ? nil : query
        return c.url!
    }

    private func keep(_ t: TokenResponse) throws(APIError) {
        guard let a = t.accessToken, let r = t.refreshToken else { throw .decoding("missing tokens") }
        tokens.save(Tokens(access: a, refresh: r, deviceId: t.deviceId))
    }

    func send<T: Decodable>(_ method: String, _ path: String, query: [URLQueryItem] = [], body: (any Encodable)? = nil, auth: Bool = true) async throws(APIError) -> T {
        var (data, status) = try await perform(method, path, query: query, body: body, auth: auth)
        if status == 401 && auth {
            guard await refresh() else { throw .signedOut }
            (data, status) = try await perform(method, path, query: query, body: body, auth: auth)
            if status == 401 { throw .signedOut }
        }
        guard (200..<300).contains(status) else {
            if status == 429 { throw .server(status: 429, code: "rate") }
            let code = (try? JSONDecoder().decode(ErrorBody.self, from: data))?.code ?? "error"
            throw .server(status: status, code: code)
        }
        if T.self == Empty.self || data.isEmpty { return try decode(T.self, from: data.isEmpty ? Data("{}".utf8) : data) }
        return try decode(T.self, from: data)
    }

    private func decode<T: Decodable>(_ type: T.Type, from data: Data) throws(APIError) -> T {
        do { return try JSONDecoder().decode(type, from: data) } catch { throw .decoding(String(describing: error)) }
    }

    private func perform(_ method: String, _ path: String, query: [URLQueryItem] = [], body: (any Encodable)?, auth: Bool) async throws(APIError) -> (Data, Int) {
        var req = URLRequest(url: endpoint(path, query: query))
        req.httpMethod = method
        req.timeoutInterval = 30
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            do { req.httpBody = try JSONEncoder().encode(body) } catch { throw .decoding(String(describing: error)) }
        }
        if auth, let t = tokens.load() { req.setValue("Bearer \(t.access)", forHTTPHeaderField: "Authorization") }
        do {
            let (data, resp) = try await session.data(for: req)
            return (data, (resp as? HTTPURLResponse)?.statusCode ?? 0)
        } catch {
            throw .network(error.localizedDescription)
        }
    }

    /// True when new tokens are stored. A rejected refresh token signs the device out; a network failure does not.
    func refresh() async -> Bool {
        if let refreshing { return await refreshing.value }
        let task = Task { await doRefresh() }
        refreshing = task
        let ok = await task.value
        refreshing = nil
        return ok
    }

    private func doRefresh() async -> Bool {
        guard let current = tokens.load() else { onSignedOut(); return false }
        do {
            let (data, status) = try await perform("POST", "auth/refresh", body: ["refresh_token": current.refresh], auth: false)
            if status == 401 || status == 403 {
                tokens.save(nil)
                onSignedOut()
                return false
            }
            guard (200..<300).contains(status) else { return false }
            let t = try decode(TokenResponse.self, from: data)
            guard let a = t.accessToken, let r = t.refreshToken else { return false }
            tokens.save(Tokens(access: a, refresh: r, deviceId: t.deviceId ?? current.deviceId))
            return true
        } catch {
            return false
        }
    }
}
