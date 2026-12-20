#!/bin/sh
# Builds cal-core to WebAssembly for the Node server and the web (D-098): pkg/node and pkg/web, outside git.
# Needs rustup (toolchain from rust-toolchain.toml) and wasm-bindgen-cli of the same version as the
# wasm-bindgen crate in Cargo.lock: cargo install wasm-bindgen-cli --version 0.2.130 --locked
# With wasm-opt (Binaryen: brew install binaryen, apk add binaryen) on the PATH the output also loses the names
# section and gets smaller and a bit faster; without it the build still works, only bigger.
set -eu
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/opt/rustup/bin:$HOME/.cargo/bin:$PATH"
cargo build --locked --release --lib --target wasm32-unknown-unknown --features wasm
WASM=target/wasm32-unknown-unknown/release/cal_core.wasm
rm -rf pkg
wasm-bindgen --target nodejs --out-dir pkg/node "$WASM"
echo '{"type":"commonjs"}' > pkg/node/package.json # CommonJS also under a package.json with "type": "module"
wasm-bindgen --target web --out-dir pkg/web "$WASM"
if command -v wasm-opt >/dev/null; then
  for f in pkg/node/cal_core_bg.wasm pkg/web/cal_core_bg.wasm; do
    wasm-opt -Os --strip-debug --strip-producers "$f" -o "$f.opt" && mv "$f.opt" "$f"
  done
else
  echo "wasm-opt not found, the WASM stays unoptimized" >&2
fi
ls -l pkg/node/*.wasm pkg/web/*.wasm
for f in pkg/web/*.wasm; do echo "$f: $(gzip -9c "$f" | wc -c | tr -d ' ') bytes gzipped"; done
