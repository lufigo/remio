#!/bin/sh
# Builds the calendar core (cal-core/ at the repo root, D-098) for the Apple client, like build-yrs.sh does the Yjs bridge:
# a static XCFramework for iOS, the iOS simulator (arm64 and x86_64) and macOS (arm64 and x86_64), plus the Swift bindings from UniFFI.
# Outputs are not committed: run this once after checkout and again whenever cal-core changes.
#   apple/RemioCore/Frameworks/CalCoreFFI.xcframework
#   apple/RemioCore/Sources/CalCore/cal_core.swift
# Needs rustup (the toolchain pinned in cal-core/rust-toolchain.toml is installed on first use) and Xcode.
set -eu

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
CRATE="$ROOT/cal-core"
CORE="$ROOT/apple/RemioCore"
export CARGO_TARGET_DIR="$CRATE/target"
export PATH="/opt/homebrew/opt/rustup/bin:$HOME/.cargo/bin:$PATH"
TARGETS="aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios aarch64-apple-darwin x86_64-apple-darwin"

cd "$CRATE"
TOOLCHAIN=$(sed -n 's/^channel *= *"\(.*\)"/\1/p' rust-toolchain.toml)
# shellcheck disable=SC2086
rustup target add --toolchain "$TOOLCHAIN" $TARGETS >/dev/null

# The crate declares cdylib and rlib (what Android and the WASM need); Apple links a static library instead.
for t in $TARGETS; do
  IPHONEOS_DEPLOYMENT_TARGET=18.0 MACOSX_DEPLOYMENT_TARGET=15.0 \
    cargo rustc --locked --release --lib --features uniffi --target "$t" --crate-type staticlib
done

# The binding generator reads the UniFFI metadata from a host build of the library.
cargo build --locked --release --lib --features uniffi
GEN="$CARGO_TARGET_DIR/swift"
# The headers go into a folder named after the module: the Yjs bridge's module.modulemap already sits at the top
# of the include folder SwiftPM merges, and clang also looks for <include>/<Module>/module.modulemap.
rm -rf "$GEN" && mkdir -p "$GEN/headers/cal_coreFFI"
cargo run -q --locked --release --features bindgen --bin uniffi-bindgen generate \
  --library "$CARGO_TARGET_DIR/release/libcal_core.dylib" --language swift --out-dir "$GEN"
cp "$GEN/cal_coreFFI.h" "$GEN/headers/cal_coreFFI/"
cp "$GEN/cal_coreFFI.modulemap" "$GEN/headers/cal_coreFFI/module.modulemap"

OUT="$CORE/Frameworks/CalCoreFFI.xcframework"
rm -rf "$OUT"
# One XCFramework slice per platform: both simulator architectures go into one fat library.
SIM="$CARGO_TARGET_DIR/ios-sim-universal"
mkdir -p "$SIM"
lipo -create "$CARGO_TARGET_DIR/aarch64-apple-ios-sim/release/libcal_core.a" \
  "$CARGO_TARGET_DIR/x86_64-apple-ios/release/libcal_core.a" -output "$SIM/libcal_core.a"
# Release archives of the Mac app are universal, so the macOS slice holds both architectures too.
MAC="$CARGO_TARGET_DIR/macos-universal"
mkdir -p "$MAC"
lipo -create "$CARGO_TARGET_DIR/aarch64-apple-darwin/release/libcal_core.a" \
  "$CARGO_TARGET_DIR/x86_64-apple-darwin/release/libcal_core.a" -output "$MAC/libcal_core.a"
ARGS=""
for lib in "$CARGO_TARGET_DIR/aarch64-apple-ios/release" "$SIM" "$MAC"; do
  ARGS="$ARGS -library $lib/libcal_core.a -headers $GEN/headers"
done
# shellcheck disable=SC2086
xcodebuild -create-xcframework $ARGS -output "$OUT" >/dev/null

mkdir -p "$CORE/Sources/CalCore"
cp "$GEN/cal_core.swift" "$CORE/Sources/CalCore/cal_core.swift"
echo "Built $OUT and Sources/CalCore/cal_core.swift"
