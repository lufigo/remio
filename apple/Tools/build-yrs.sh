#!/bin/sh
# Builds the Yjs bridge (yrs-bridge/ at the repo root, D-064, D-076) for the Apple client:
# a static XCFramework for iOS, the iOS simulator (arm64 and x86_64) and macOS (arm64 and x86_64), plus the Swift bindings from UniFFI.
# Outputs are not committed: run this once after checkout and again whenever yrs-bridge changes.
#   apple/RemioCore/Frameworks/YrsBridgeFFI.xcframework
#   apple/RemioCore/Sources/YrsBridge/yrs_bridge.swift
# Needs rustup (the toolchain pinned in yrs-bridge/rust-toolchain.toml is installed on first use) and Xcode.
set -eu

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
CRATE="$ROOT/yrs-bridge"
CORE="$ROOT/apple/RemioCore"
export CARGO_TARGET_DIR="$CRATE/target"
export PATH="/opt/homebrew/opt/rustup/bin:$HOME/.cargo/bin:$PATH"
TARGETS="aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios aarch64-apple-darwin x86_64-apple-darwin"

cd "$CRATE"
TOOLCHAIN=$(sed -n 's/^channel *= *"\(.*\)"/\1/p' rust-toolchain.toml)
# shellcheck disable=SC2086
rustup target add --toolchain "$TOOLCHAIN" $TARGETS >/dev/null

# The crate declares cdylib and lib (what Android needs); Apple links a static library instead.
for t in $TARGETS; do
  IPHONEOS_DEPLOYMENT_TARGET=18.0 MACOSX_DEPLOYMENT_TARGET=15.0 \
    cargo rustc --locked --release --lib --target "$t" --crate-type staticlib
done

# The binding generator reads the UniFFI metadata from a host build of the library.
cargo build --locked --release --lib
GEN="$CARGO_TARGET_DIR/swift"
rm -rf "$GEN" && mkdir -p "$GEN/headers"
cargo run -q --locked --release --bin uniffi-bindgen generate \
  --library "$CARGO_TARGET_DIR/release/libyrs_bridge.dylib" --language swift --out-dir "$GEN"
cp "$GEN/yrs_bridgeFFI.h" "$GEN/headers/"
cp "$GEN/yrs_bridgeFFI.modulemap" "$GEN/headers/module.modulemap"

OUT="$CORE/Frameworks/YrsBridgeFFI.xcframework"
rm -rf "$OUT"
# One XCFramework slice per platform: both simulator architectures go into one fat library.
SIM="$CARGO_TARGET_DIR/ios-sim-universal"
mkdir -p "$SIM"
lipo -create "$CARGO_TARGET_DIR/aarch64-apple-ios-sim/release/libyrs_bridge.a" \
  "$CARGO_TARGET_DIR/x86_64-apple-ios/release/libyrs_bridge.a" -output "$SIM/libyrs_bridge.a"
# Release archives of the Mac app are universal, so the macOS slice holds both architectures too.
MAC="$CARGO_TARGET_DIR/macos-universal"
mkdir -p "$MAC"
lipo -create "$CARGO_TARGET_DIR/aarch64-apple-darwin/release/libyrs_bridge.a" \
  "$CARGO_TARGET_DIR/x86_64-apple-darwin/release/libyrs_bridge.a" -output "$MAC/libyrs_bridge.a"
ARGS=""
for lib in "$CARGO_TARGET_DIR/aarch64-apple-ios/release" "$SIM" "$MAC"; do
  ARGS="$ARGS -library $lib/libyrs_bridge.a -headers $GEN/headers"
done
# shellcheck disable=SC2086
xcodebuild -create-xcframework $ARGS -output "$OUT" >/dev/null

mkdir -p "$CORE/Sources/YrsBridge"
cp "$GEN/yrs_bridge.swift" "$CORE/Sources/YrsBridge/yrs_bridge.swift"
echo "Built $OUT and Sources/YrsBridge/yrs_bridge.swift"
