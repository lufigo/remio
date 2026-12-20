#!/bin/sh
# Builds cal-core to WebAssembly for the Node server and the web (D-098): pkg/node and pkg/web, outside git.
# Needs rustup (toolchain from rust-toolchain.toml) and wasm-bindgen-cli of the same version as the
# wasm-bindgen crate in Cargo.lock: cargo install wasm-bindgen-cli --version 0.2.130 --locked
set -eu
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/opt/rustup/bin:$HOME/.cargo/bin:$PATH"
cargo build --locked --release --lib --target wasm32-unknown-unknown --features wasm
WASM=target/wasm32-unknown-unknown/release/cal_core.wasm
rm -rf pkg
wasm-bindgen --target nodejs --out-dir pkg/node "$WASM"
wasm-bindgen --target web --out-dir pkg/web "$WASM"
ls -l pkg/node/*.wasm pkg/web/*.wasm
