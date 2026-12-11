import Foundation
import RemioCore
import SwiftUI
#if canImport(UIKit)
import UIKit
#endif

/// A server that answered: its address, version and how to sign in to it (D-075).
struct ServerProbe: Equatable {
    let url: URL
    let version: String?
    let config: AuthConfig
    var host: String { ServerAddress.display(url) }
}

/// App state: the server, the session and the local database. Signing in follows D-075, tokens live in the Keychain.
@Observable
final class AppModel {
    enum Phase: Equatable { case launching, signedOut, signedIn(Me) }

    private(set) var phase: Phase = .launching
    /// The session ended on the server (refresh token rejected): the sign-in screen says so.
    private(set) var expired = false
    private(set) var serverURL: URL?
    private(set) var api: APIClient?

    private let tokens: TokenStore = KeychainTokenStore()
    private let defaults = UserDefaults.standard
    private var database: AppDatabase?

    /// Plain HTTP only to this machine and only in Debug builds, to test against `docker compose` (D-022).
    static var allowLocalHTTP: Bool {
        #if DEBUG
        true
        #else
        false
        #endif
    }

    init() {
        serverURL = defaults.url(forKey: Keys.server)
    }

    func start() async {
        database = try? AppDatabase.onDisk(at: URL.applicationSupportDirectory.appending(path: "remio/remio.sqlite"))
        guard let url = serverURL, tokens.load() != nil else {
            phase = .signedOut
            return
        }
        let api = client(for: url)
        self.api = api
        if let cached = cachedMe { phase = .signedIn(cached) } // offline-first: the last known account
        do {
            let me = try await api.me()
            remember(me)
            phase = .signedIn(me)
        } catch .signedOut {
            sessionEnded()
        } catch {
            if cachedMe == nil { phase = .signedOut }
        }
    }

    // MARK: sign-in

    func probe(_ input: String) async throws -> ServerProbe {
        let url = try ServerAddress.normalize(input, allowLocalHTTP: Self.allowLocalHTTP)
        let api = APIClient(server: url, tokens: MemoryTokenStore())
        let health = try await api.health()
        let config = try await api.authConfig()
        return ServerProbe(url: url, version: health.version, config: config)
    }

    func signIn(_ server: ServerProbe, email: String, password: String) async throws(APIError) {
        let api = client(for: server.url)
        try await api.login(email: email.trimmingCharacters(in: .whitespaces), password: password, device: Self.device)
        try await finishSignIn(api, server: server.url)
    }

    func register(_ server: ServerProbe, name: String, email: String, password: String) async throws(APIError) -> APIClient.Registration {
        let api = client(for: server.url)
        let r = try await api.register(name: name.trimmingCharacters(in: .whitespaces), email: email.trimmingCharacters(in: .whitespaces),
                                       password: password, device: Self.device)
        if r == .signedIn { try await finishSignIn(api, server: server.url) }
        return r
    }

    /// OIDC button: the authorization code from ASWebAuthenticationSession, exchanged for remio tokens.
    func signInOIDC(_ server: ServerProbe, request: OIDCRequest, callback: URL) async throws(APIError) {
        guard let code = request.code(from: callback) else { throw .server(status: 400, code: "denied") }
        let api = client(for: server.url)
        try await api.exchange(code: code, verifier: request.verifier, redirectURI: request.redirectURI, device: Self.device)
        try await finishSignIn(api, server: server.url)
    }

    func forgotPassword(_ server: ServerProbe, email: String) async throws(APIError) -> Bool {
        try await APIClient(server: server.url, tokens: MemoryTokenStore()).forgotPassword(email: email.trimmingCharacters(in: .whitespaces))
    }

    func resendVerification(_ server: ServerProbe, email: String) async throws(APIError) {
        try await APIClient(server: server.url, tokens: MemoryTokenStore()).resendVerification(email: email.trimmingCharacters(in: .whitespaces))
    }

    /// Signs this device out and forgets the account's local data, unsent changes too.
    func signOut() async {
        await api?.logout()
        tokens.save(nil)
        try? database?.eraseAll()
        defaults.removeObject(forKey: Keys.me)
        api = nil
        expired = false
        phase = .signedOut
    }

    // MARK: private

    private enum Keys {
        static let server = "server"
        static let me = "me"
    }

    private func client(for url: URL) -> APIClient {
        APIClient(server: url, tokens: tokens, onSignedOut: { [weak self] in
            Task { @MainActor in self?.sessionEnded() }
        })
    }

    private func finishSignIn(_ api: APIClient, server: URL) async throws(APIError) {
        let me = try await api.me()
        if serverURL != server { try? database?.eraseAll() } // another server: nothing of the old one may stay
        serverURL = server
        defaults.set(server, forKey: Keys.server)
        remember(me)
        self.api = api
        expired = false
        phase = .signedIn(me)
    }

    private func sessionEnded() {
        guard phase != .signedOut else { return }
        expired = true
        api = nil
        phase = .signedOut
    }

    private func remember(_ me: Me) {
        defaults.set(try? JSONEncoder().encode(me), forKey: Keys.me)
    }

    private var cachedMe: Me? {
        defaults.data(forKey: Keys.me).flatMap { try? JSONDecoder().decode(Me.self, from: $0) }
    }

    static var device: DeviceInfo {
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0"
        #if canImport(UIKit)
        let name = UIDevice.current.name
        #else
        let name = Host.current().localizedName ?? "Mac"
        #endif
        return DeviceInfo(name: name, platform: "ios", appVersion: version)
    }
}
