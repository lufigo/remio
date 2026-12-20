#if os(macOS)
import SwiftUI
#if SPARKLE
import Sparkle
#endif

/// Updates of the version from GitHub (D-081). Sparkle is linked only in the `Remio-DMG` target (compilation condition
/// SPARKLE); the build for the App Store updates through the store and shows nothing of this. Without the public key in
/// Info.plist (a local build) Sparkle stays off, because it would refuse every update anyway.
@MainActor @Observable
final class AppUpdater {
    static let shared = AppUpdater()

    /// Whether this build updates itself: the DMG build with the signing key of the feed.
    let isAvailable: Bool
    private(set) var canCheck = false
    var checksAutomatically = false {
        didSet { applyAutomaticChecks() }
    }
    /// Whether the app also takes beta versions (the `beta` channel of the feed). A beta build starts with it on, so whoever
    /// installed a beta keeps getting the next one; turning it off waits for the next final version, it never goes back.
    var takesBetas = AppUpdater.betaDefault {
        didSet { UserDefaults.standard.set(takesBetas, forKey: AppUpdater.betaKey) }
    }

    nonisolated static let betaKey = "updates.beta"
    /// Release builds number X.Y.Z as XXYYZZNN: NN is 99 for a final version and the beta number otherwise (release.yml).
    nonisolated static var isBetaBuild: Bool {
        let build = Int(Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "") ?? 0
        return build >= 100_000 && build % 100 != 99
    }
    nonisolated static var betaDefault: Bool {
        UserDefaults.standard.object(forKey: betaKey) as? Bool ?? isBetaBuild
    }

    #if SPARKLE
    private let controller: SPUStandardUpdaterController
    private let channels = Channels()
    private var observation: NSKeyValueObservation?

    private init() {
        let key = Bundle.main.object(forInfoDictionaryKey: "SUPublicEDKey") as? String ?? ""
        isAvailable = !key.isEmpty
        controller = SPUStandardUpdaterController(startingUpdater: isAvailable, updaterDelegate: channels, userDriverDelegate: nil)
        guard isAvailable else { return }
        checksAutomatically = controller.updater.automaticallyChecksForUpdates
        observation = controller.updater.observe(\.canCheckForUpdates, options: [.initial, .new]) { [weak self] updater, _ in
            let can = updater.canCheckForUpdates
            Task { @MainActor in self?.canCheck = can }
        }
    }

    func check() { if isAvailable { controller.checkForUpdates(nil) } }
    private func applyAutomaticChecks() {
        if isAvailable, controller.updater.automaticallyChecksForUpdates != checksAutomatically {
            controller.updater.automaticallyChecksForUpdates = checksAutomatically
        }
    }
    #else
    private init() { isAvailable = false }
    func check() {}
    private func applyAutomaticChecks() {}
    #endif
}

#if SPARKLE
/// Items of the feed with `<sparkle:channel>beta</sparkle:channel>` reach only apps that take betas; items without a
/// channel reach everyone, so builds older than the beta channel never see a beta.
private final class Channels: NSObject, SPUUpdaterDelegate {
    func allowedChannels(for updater: SPUUpdater) -> Set<String> {
        AppUpdater.betaDefault ? ["beta"] : []
    }
}
#endif
#endif
