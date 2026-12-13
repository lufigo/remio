import Foundation
import Security

/// Access and refresh token of this device. Saved together: a rotated refresh token must never be stored without
/// its access token or the other way round (a crash in between would revoke the device, SERVER.md).
public struct Tokens: Codable, Hashable, Sendable {
    public var access: String
    public var refresh: String
    public var deviceId: String?

    public init(access: String, refresh: String, deviceId: String?) {
        self.access = access; self.refresh = refresh; self.deviceId = deviceId
    }
}

public protocol TokenStore: Sendable {
    func load() -> Tokens?
    func save(_ tokens: Tokens?)
}

public final class MemoryTokenStore: TokenStore, @unchecked Sendable {
    private let lock = NSLock()
    private var tokens: Tokens?
    public init(_ tokens: Tokens? = nil) { self.tokens = tokens }
    public func load() -> Tokens? { lock.withLock { tokens } }
    public func save(_ tokens: Tokens?) { lock.withLock { self.tokens = tokens } }
}

/// Tokens in the Keychain, readable after the first unlock (background sync) and never leaving this device.
public final class KeychainTokenStore: TokenStore {
    private let service: String
    private let account: String

    public init(service: String = "cz.remio.app", account: String = "session") {
        self.service = service
        self.account = account
    }

    private var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account,
         kSecUseDataProtectionKeychain as String: Self.dataProtection]
    }

    /// The data protection Keychain needs an app signed by the team. A Mac build signed only for this machine (a
    /// developer's, before the Mac is registered in the account) is refused it, and keeps the tokens in the Mac's login
    /// Keychain instead. iOS and every signed build use the data protection Keychain.
    private static let dataProtection: Bool = {
        #if os(macOS)
        // A read of a missing item says "not found" even without the entitlement; only a write is refused.
        let probe: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "cz.remio.app.probe",
                                    kSecUseDataProtectionKeychain as String: true]
        var add = probe
        add[kSecValueData as String] = Data()
        let status = SecItemAdd(add as CFDictionary, nil)
        SecItemDelete(probe as CFDictionary)
        return status != errSecMissingEntitlement
        #else
        true
        #endif
    }()

    public func load() -> Tokens? {
        var q = query
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return try? JSONDecoder().decode(Tokens.self, from: data)
    }

    public func save(_ tokens: Tokens?) {
        guard let tokens, let data = try? JSONEncoder().encode(tokens) else {
            SecItemDelete(query as CFDictionary)
            return
        }
        let attrs: [String: Any] = [kSecValueData as String: data, kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        if SecItemUpdate(query as CFDictionary, attrs as CFDictionary) == errSecItemNotFound {
            var add = query
            add.merge(attrs) { $1 }
            SecItemAdd(add as CFDictionary, nil)
        }
    }
}
