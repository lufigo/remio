# cal-core (D-098): recurrence and time zones in Rust, loaded as WebAssembly by the server and by the web calendar
FROM rust:1.100.1-alpine AS calcore
# RUSTUP_TOOLCHAIN: the image's own toolchain (the same version as remio-core/cal-core/rust-toolchain.toml), without its Android targets
ENV RUSTUP_TOOLCHAIN=1.100.1
RUN apk add --no-cache musl-dev binaryen && rustup target add wasm32-unknown-unknown \
 && cargo install wasm-bindgen-cli --version 0.2.130 --locked
WORKDIR /src/remio-core/cal-core
COPY remio-core/cal-core/Cargo.toml remio-core/cal-core/Cargo.lock ./
COPY remio-core/cal-core/src src
RUN cargo build --locked --release --lib --target wasm32-unknown-unknown --features wasm \
 && wasm-bindgen --target nodejs --out-dir /out/node target/wasm32-unknown-unknown/release/cal_core.wasm \
 && echo '{"type":"commonjs"}' > /out/node/package.json \
 && wasm-bindgen --target web --out-dir /out/web target/wasm32-unknown-unknown/release/cal_core.wasm \
 && for f in /out/node/cal_core_bg.wasm /out/web/cal_core_bg.wasm; do wasm-opt -Os --strip-debug --strip-producers "$f" -o "$f.opt" && mv "$f.opt" "$f"; done

FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /app

FROM base AS build
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY server/package.json server/
COPY web/package.json web/
RUN pnpm install --frozen-lockfile
COPY server server
COPY web web
COPY --from=calcore /out/web remio-core/cal-core/pkg/web
RUN pnpm --filter @remio/web build
RUN pnpm --filter @remio/server build \
 && cp -r server/src/db/migrations server/dist/db/migrations
RUN pnpm --filter @remio/server deploy --legacy --prod /out

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /out /app
COPY --from=build /app/server/dist /app/dist
COPY --from=build /app/web/dist /app/web
COPY --from=calcore /out/node /app/cal-core/node
RUN mkdir /data && chown node /data
USER node
EXPOSE 3000
HEALTHCHECK CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", "dist/index.js"]
