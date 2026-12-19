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

    #if SPARKLE
    private let controller: SPUStandardUpdaterController
    private var observation: NSKeyValueObservation?

    private init() {
        let key = Bundle.main.object(forInfoDictionaryKey: "SUPublicEDKey") as? String ?? ""
        isAvailable = !key.isEmpty
        controller = SPUStandardUpdaterController(startingUpdater: isAvailable, updaterDelegate: nil, userDriverDelegate: nil)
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
#endif
