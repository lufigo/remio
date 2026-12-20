// swift-tools-version: 6.0
import PackageDescription

// Shared logic of the Apple client (D-066): model, GRDB, sync, network. Tested with `swift test`, no simulator needed.
let package = Package(
    name: "RemioCore",
    defaultLocalization: "en",
    platforms: [.iOS(.v18), .macOS(.v15)],
    products: [.library(name: "RemioCore", targets: ["RemioCore"])],
    dependencies: [.package(url: "https://github.com/groue/GRDB.swift.git", from: "7.12.0")],
    targets: [
        .target(name: "RemioCore", dependencies: [.product(name: "GRDB", package: "GRDB.swift"), "YrsBridge", "CalCore"]),
        // The Yjs bridge (D-076): both are built by apple/Tools/build-yrs.sh and not committed.
        .binaryTarget(name: "YrsBridgeFFI", path: "Frameworks/YrsBridgeFFI.xcframework"),
        .target(name: "YrsBridge", dependencies: ["YrsBridgeFFI"], swiftSettings: [.swiftLanguageMode(.v5)]),
        // The calendar core (D-098): built by apple/Tools/build-cal-core.sh and not committed either.
        .binaryTarget(name: "CalCoreFFI", path: "Frameworks/CalCoreFFI.xcframework"),
        .target(name: "CalCore", dependencies: ["CalCoreFFI"], swiftSettings: [.swiftLanguageMode(.v5)]),
        .testTarget(name: "RemioCoreTests", dependencies: ["RemioCore", "YrsBridge", "CalCore"]),
    ]
)
