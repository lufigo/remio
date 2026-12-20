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
        // The Rust of the Yjs bridge (D-076) and of the calendar core (D-098) in one static library, and the Swift
        // bindings of both: built by apple/Tools/build-rust.sh and not committed.
        .binaryTarget(name: "RemioFFI", path: "Frameworks/RemioFFI.xcframework"),
        .target(name: "YrsBridge", dependencies: ["RemioFFI"], swiftSettings: [.swiftLanguageMode(.v5)]),
        .target(name: "CalCore", dependencies: ["RemioFFI"], swiftSettings: [.swiftLanguageMode(.v5)]),
        .testTarget(name: "RemioCoreTests", dependencies: ["RemioCore", "YrsBridge", "CalCore"]),
    ]
)
