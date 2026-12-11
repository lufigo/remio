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
        .target(name: "RemioCore", dependencies: [.product(name: "GRDB", package: "GRDB.swift")]),
        .testTarget(name: "RemioCoreTests", dependencies: ["RemioCore"]),
    ]
)
