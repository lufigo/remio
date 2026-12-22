#!/bin/sh
# Everything release.yml runs, locally, before a tag is made: tests, checks and the server image for both
# architectures, from a clean clone of a commit (default origin/main), so uncommitted files cannot hide a problem.
# Usage: ops/preflight.sh [ref]
set -eu
repo="$(cd "$(dirname "$0")/.." && pwd)"
git -C "$repo" fetch -q origin
sha="$(git -C "$repo" rev-parse --verify "${1:-origin/main}^{commit}")"
tmp="$(mktemp -d)"
id="remio-preflight-$$"
cleanup() {
  docker rm -f "$id-db" > /dev/null 2>&1 || true
  docker network rm "$id" > /dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT
trap 'exit 1' INT TERM
step() { printf '\n=== %s\n' "$1"; }

step "clean clone of $sha"
git clone -q --no-checkout "$repo" "$tmp/src"
git -C "$tmp/src" checkout -q "$sha"
git -C "$tmp/src" submodule update -q --init
cd "$tmp/src"

step "cal-core tests and WASM"
PATH="/opt/homebrew/opt/rustup/bin:$HOME/.cargo/bin:$PATH"
(cd remio-core/cal-core && cargo test --locked && ./tools/build-wasm.sh)

step "server and web: typecheck, check, tests (with Postgres)"
docker network create "$id" > /dev/null
docker run -d --name "$id-db" --network "$id" -e POSTGRES_USER=remio -e POSTGRES_PASSWORD=ci -e POSTGRES_DB=remio_test postgres:17-alpine > /dev/null
i=0
until docker exec "$id-db" pg_isready -q -h 127.0.0.1 -U remio -d remio_test; do
  i=$((i + 1)); [ "$i" -lt 60 ] || { echo "postgres did not start"; exit 1; }; sleep 1
done
docker run --rm --network "$id" -v "$tmp/src":/app -w /app -e CI=true \
  -v remio-pnpm-store:/pnpm-store -e npm_config_store_dir=/pnpm-store \
  -e TEST_DATABASE_URL="postgres://remio:ci@$id-db:5432/remio_test" node:22-alpine \
  sh -c 'corepack enable && pnpm install --frozen-lockfile && pnpm -r typecheck && pnpm --filter @remio/web check && pnpm -r test'

for platform in linux/amd64 linux/arm64; do
  step "server image $platform"
  docker build --platform "$platform" -t "remio-preflight:${platform#linux/}" .
done

step "PREFLIGHT PASSED for $sha"
