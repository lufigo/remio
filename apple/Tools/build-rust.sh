#!/bin/sh
# Builds the Rust of the Apple client: the Yjs bridge (yrs-bridge/, D-076) and the calendar core (cal-core/, D-098), as
# ONE static XCFramework for iOS, the iOS simulator (arm64 and x86_64) and macOS (arm64 and x86_64), plus the Swift
# bindings of both from UniFFI. One library, because two Rust static libraries each carry the standard library and the
# Mac linker refuses the duplicate symbols (apple/RustFFI re-exports both crates). Outputs are not committed: run this
# once after checkout and again whenever yrs-bridge/ or cal-core/ changes.
#   apple/RemioCore/Frameworks/RemioFFI.xcframework
#   apple/RemioCore/Sources/YrsBridge/yrs_bridge.swift
#   apple/RemioCore/Sources/CalCore/cal_core.swift
# Needs rustup (the pinned toolchain is installed on first use) and Xcode.
set -eu

ROOT=$(cd "$(dirname "$0")/../.." && pwd)
CORE="$ROOT/apple/RemioCore"
FFI="$ROOT/apple/RustFFI"
export PATH="/opt/homebrew/opt/rustup/bin:$HOME/.cargo/bin:$PATH"
TARGETS="aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios aarch64-apple-darwin x86_64-apple-darwin"
GEN="$FFI/target/swift"
rm -rf "$GEN" && mkdir -p "$GEN/headers"

# The Swift bindings: each generator reads the UniFFI metadata from a host build of its own crate, with its own lockfile.
# The headers go into a folder per module: clang finds <include>/<Module>/module.modulemap.
bindings() { # crate dir, library name, cargo feature arguments
  (
    cd "$ROOT/$1"
    export CARGO_TARGET_DIR="$ROOT/$1/target"
    # shellcheck disable=SC2086
    cargo build --locked --release --lib $3
    # shellcheck disable=SC2086
    cargo run -q --locked --release $3 --bin uniffi-bindgen generate \
      --library "$CARGO_TARGET_DIR/release/lib$2.dylib" --language swift --out-dir "$GEN/$2"
    mkdir -p "$GEN/headers/$2FFI"
    cp "$GEN/$2/$2FFI.h" "$GEN/headers/$2FFI/"
    cp "$GEN/$2/$2FFI.modulemap" "$GEN/headers/$2FFI/module.modulemap"
  )
}
bindings yrs-bridge yrs_bridge ""
bindings cal-core cal_core "--features bindgen"

# The library for every Apple target, from apple/RustFFI with its own lockfile (the same versions as the two crates).
cd "$FFI"
export CARGO_TARGET_DIR="$FFI/target"
TOOLCHAIN=$(sed -n 's/^channel *= *"\(.*\)"/\1/p' rust-toolchain.toml)
# shellcheck disable=SC2086
rustup target add --toolchain "$TOOLCHAIN" $TARGETS >/dev/null
for t in $TARGETS; do
  IPHONEOS_DEPLOYMENT_TARGET=18.0 MACOSX_DEPLOYMENT_TARGET=15.0 cargo build --locked --release --target "$t"
done

OUT="$CORE/Frameworks/RemioFFI.xcframework"
rm -rf "$OUT" "$CORE/Frameworks/YrsBridgeFFI.xcframework" "$CORE/Frameworks/CalCoreFFI.xcframework"
LIB=libremio_apple_ffi.a
# One XCFramework slice per platform: both simulator architectures go into one fat library.
SIM="$CARGO_TARGET_DIR/ios-sim-universal"
mkdir -p "$SIM"
lipo -create "$CARGO_TARGET_DIR/aarch64-apple-ios-sim/release/$LIB" "$CARGO_TARGET_DIR/x86_64-apple-ios/release/$LIB" -output "$SIM/$LIB"
# Release archives of the Mac app are universal, so the macOS slice holds both architectures too.
MAC="$CARGO_TARGET_DIR/macos-universal"
mkdir -p "$MAC"
lipo -create "$CARGO_TARGET_DIR/aarch64-apple-darwin/release/$LIB" "$CARGO_TARGET_DIR/x86_64-apple-darwin/release/$LIB" -output "$MAC/$LIB"
ARGS=""
for lib in "$CARGO_TARGET_DIR/aarch64-apple-ios/release" "$SIM" "$MAC"; do
  ARGS="$ARGS -library $lib/$LIB -headers $GEN/headers"
done
# shellcheck disable=SC2086
xcodebuild -create-xcframework $ARGS -output "$OUT" >/dev/null

mkdir -p "$CORE/Sources/YrsBridge" "$CORE/Sources/CalCore"
cp "$GEN/yrs_bridge/yrs_bridge.swift" "$CORE/Sources/YrsBridge/yrs_bridge.swift"
cp "$GEN/cal_core/cal_core.swift" "$CORE/Sources/CalCore/cal_core.swift"
echo "Built $OUT and the Swift bindings in Sources/YrsBridge and Sources/CalCore"
