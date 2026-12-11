import Foundation
import Testing
@testable import RemioCore

struct AuthConfigTests {
    private func parse(_ json: String) throws -> AuthConfig { try JSONDecoder().decode(AuthConfig.self, from: Data(json.utf8)) }

    @Test func serverWithLocalAccountsAndOidc() throws {
        let c = try parse(#"{"oidc":{"name":"PocketID","issuer":"https://id.example","client_id":"remio","scopes":["openid","profile","email"]},"local":true,"registration":false,"mail":true,"setup":false,"issuer":"https://id.example","client_id":"remio","scopes":["openid"]}"#)
        #expect(c.local)
        #expect(c.provider?.name == "PocketID")
        #expect(c.provider?.scopes == ["openid", "profile", "email"])
    }

    @Test func localAccountsOnly() throws {
        let c = try parse(#"{"oidc":null,"local":true,"registration":true,"mail":false,"setup":true}"#)
        #expect(c.provider == nil)
        #expect(c.registration && c.setup)
    }

    @Test func serverBeforeLocalAccountsIsOidcOnly() throws {
        let c = try parse(#"{"issuer":"https://id.example","client_id":"remio","scopes":["openid","profile"]}"#)
        #expect(!c.local)
        #expect(c.provider?.issuer == "https://id.example")
    }

    @Test func meFromAnOlderServerCountsAsOidc() throws {
        let m = try JSONDecoder().decode(Me.self, from: Data(#"{"id":"u1","display_name":"Jana"}"#.utf8))
        #expect(m.oidc)
        #expect(!m.hasPassword)
    }
}

struct ServerAddressTests {
    @Test func addsHttpsAndDropsTrailingSlash() throws {
        #expect(try ServerAddress.normalize(" remio.example.cz/ ").absoluteString == "https://remio.example.cz")
        #expect(try ServerAddress.normalize("https://example.cz/remio").absoluteString == "https://example.cz/remio")
    }

    @Test func refusesPlainHttpExceptLocalWhenAllowed() throws {
        #expect(throws: ServerAddress.Problem.notHTTPS) { try ServerAddress.normalize("http://remio.example.cz") }
        #expect(throws: ServerAddress.Problem.notHTTPS) { try ServerAddress.normalize("http://localhost:3000") }
        #expect(throws: ServerAddress.Problem.notHTTPS) { try ServerAddress.normalize("http://remio.example.cz", allowLocalHTTP: true) }
        #expect(try ServerAddress.normalize("http://localhost:3000", allowLocalHTTP: true).absoluteString == "http://localhost:3000")
        #expect(try ServerAddress.normalize("http://127.0.0.1:3000", allowLocalHTTP: true).port == 3000)
    }

    @Test func refusesGarbage() {
        #expect(throws: ServerAddress.Problem.empty) { try ServerAddress.normalize("  ") }
        #expect(throws: ServerAddress.Problem.invalid) { try ServerAddress.normalize("ftp://x.cz") }
        #expect(throws: ServerAddress.Problem.invalid) { try ServerAddress.normalize("remio example.cz") }
        #expect(throws: ServerAddress.Problem.invalid) { try ServerAddress.normalize("https://x.cz/?a=1") }
    }
}

struct PKCETests {
    @Test func challengeIsTheRFC7636Example() {
        #expect(OIDCRequest.challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk") == "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")
    }

    @Test func buildsTheAuthorizationURLAndChecksState() throws {
        let cfg = OIDCConfig(name: "PocketID", issuer: "https://id.example", clientId: "remio", scopes: [])
        let r = OIDCRequest.build(endpoint: URL(string: "https://id.example/authorize")!, cfg: cfg, verifier: "v", state: "s1")
        let items = URLComponents(url: r.url, resolvingAgainstBaseURL: false)!.queryItems!
        #expect(items.first { $0.name == "code_challenge_method" }?.value == "S256")
        #expect(items.first { $0.name == "redirect_uri" }?.value == "cz.remio.app:/oauth")
        #expect(items.first { $0.name == "scope" }?.value == "openid profile email")
        #expect(r.code(from: URL(string: "cz.remio.app:/oauth?code=abc&state=s1")!) == "abc")
        #expect(r.code(from: URL(string: "cz.remio.app:/oauth?code=abc&state=other")!) == nil)
    }
}

/// A fake server behind URLProtocol: answers by path, records what was asked.
final class FakeServer: URLProtocol, @unchecked Sendable {
    nonisolated(unsafe) static var handler: (URLRequest) -> (Int, String) = { _ in (404, "{}") }
    nonisolated(unsafe) static var seen: [String] = []
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        var req = request
        if req.httpBody == nil, let s = req.httpBodyStream {
            s.open(); var d = Data(); var buf = [UInt8](repeating: 0, count: 4096)
            while s.hasBytesAvailable { let n = s.read(&buf, maxLength: buf.count); if n <= 0 { break }; d.append(buf, count: n) }
            req.httpBody = d
        }
        FakeServer.seen.append("\(req.httpMethod ?? "") \(req.url!.path) \(req.value(forHTTPHeaderField: "Authorization") ?? "-")")
        let (status, body) = FakeServer.handler(req)
        client?.urlProtocol(self, didReceive: HTTPURLResponse(url: req.url!, statusCode: status, httpVersion: nil, headerFields: nil)!, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(body.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}

    static func session() -> URLSession {
        let c = URLSessionConfiguration.ephemeral
        c.protocolClasses = [FakeServer.self]
        return URLSession(configuration: c)
    }
}

@Suite(.serialized)
struct APIClientTests {
    @Test func endpointsHaveOneSlashAndTheQuery() async {
        for server in ["http://localhost:3000", "https://remio.test/sub"] {
            let api = APIClient(server: URL(string: server)!, tokens: MemoryTokenStore())
            let url = await api.endpoint("sync/pull", query: [URLQueryItem(name: "cursor", value: "0")])
            #expect(url.absoluteString == server + "/api/v1/sync/pull?cursor=0")
        }
    }

    let device = DeviceInfo(name: "iPhone", platform: "ios", appVersion: "0.1.0")

    @Test func loginStoresTokensAndSendsThem() async throws {
        FakeServer.seen = []
        FakeServer.handler = { req in
            switch req.url!.path {
            case "/api/v1/auth/login":
                let body = try! JSONSerialization.jsonObject(with: req.httpBody!) as! [String: Any]
                #expect((body["device"] as? [String: Any])?["platform"] as? String == "ios")
                return (200, #"{"access_token":"A1","refresh_token":"R1","expires_in":900,"device_id":"d1"}"#)
            case "/api/v1/me": return (200, #"{"id":"u1","display_name":"Jana","email":"jana@example.com","has_password":true,"oidc":false}"#)
            default: return (404, "{}")
            }
        }
        let store = MemoryTokenStore()
        let api = APIClient(server: URL(string: "https://remio.test")!, tokens: store, session: FakeServer.session())
        try await api.login(email: "jana@example.com", password: "heslo-heslo", device: device)
        #expect(store.load() == Tokens(access: "A1", refresh: "R1", deviceId: "d1"))
        let me = try await api.me()
        #expect(me.email == "jana@example.com" && me.hasPassword && !me.oidc)
        #expect(FakeServer.seen.last == "GET /api/v1/me Bearer A1")
    }

    @Test func wrongPasswordKeepsTheServerCode() async {
        FakeServer.handler = { _ in (401, #"{"code":"invalid_credentials","message":"x"}"#) }
        let api = APIClient(server: URL(string: "https://remio.test")!, tokens: MemoryTokenStore(), session: FakeServer.session())
        await #expect(throws: APIError.server(status: 401, code: "invalid_credentials")) {
            try await api.login(email: "a@b.cz", password: "x", device: device)
        }
        FakeServer.handler = { _ in (429, #"{"code":"rate_limited"}"#) }
        await #expect(throws: APIError.server(status: 429, code: "rate")) {
            try await api.login(email: "a@b.cz", password: "x", device: device)
        }
    }

    @Test func registrationWaitingForEmail() async throws {
        FakeServer.handler = { _ in (202, #"{"status":"verify_email"}"#) }
        let store = MemoryTokenStore()
        let api = APIClient(server: URL(string: "https://remio.test")!, tokens: store, session: FakeServer.session())
        #expect(try await api.register(name: "Jana", email: "j@x.cz", password: "0123456789", device: device) == .verifyEmail)
        #expect(store.load() == nil)
    }

    @Test func refreshesOnceOn401AndRetries() async throws {
        FakeServer.seen = []
        FakeServer.handler = { req in
            let auth = req.value(forHTTPHeaderField: "Authorization")
            switch req.url!.path {
            case "/api/v1/me": return auth == "Bearer A2" ? (200, #"{"id":"u1","display_name":"Jana"}"#) : (401, #"{"code":"unauthorized"}"#)
            case "/api/v1/auth/refresh": return (200, #"{"access_token":"A2","refresh_token":"R2","device_id":"d1"}"#)
            default: return (404, "{}")
            }
        }
        let store = MemoryTokenStore(Tokens(access: "A1", refresh: "R1", deviceId: "d1"))
        let api = APIClient(server: URL(string: "https://remio.test")!, tokens: store, session: FakeServer.session())
        #expect(try await api.me().displayName == "Jana")
        #expect(store.load()?.refresh == "R2")
        #expect(FakeServer.seen.filter { $0.contains("refresh") }.count == 1)
    }

    @Test func rejectedRefreshSignsOut() async {
        FakeServer.handler = { req in
            req.url!.path == "/api/v1/auth/refresh" ? (401, #"{"code":"invalid_grant"}"#) : (401, #"{"code":"unauthorized"}"#)
        }
        final class Flag: @unchecked Sendable { var on = false }
        let flag = Flag()
        let store = MemoryTokenStore(Tokens(access: "A1", refresh: "R1", deviceId: "d1"))
        let api = APIClient(server: URL(string: "https://remio.test")!, tokens: store, session: FakeServer.session(), onSignedOut: { flag.on = true })
        await #expect(throws: APIError.signedOut) { try await api.me() }
        #expect(store.load() == nil)
        #expect(flag.on)
    }
}
