FROM node:26-alpine AS base
RUN corepack enable
WORKDIR /app

FROM base AS build
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY server/package.json server/
COPY web/package.json web/
RUN pnpm install --frozen-lockfile
COPY server server
COPY web web
RUN pnpm --filter @remio/web build
RUN pnpm --filter @remio/server build \
 && cp -r server/src/db/migrations server/dist/db/migrations
RUN pnpm --filter @remio/server deploy --legacy --prod /out

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /out /app
COPY --from=build /app/server/dist /app/dist
COPY --from=build /app/web/dist /app/web
RUN mkdir /data && chown node /data
USER node
EXPOSE 3000
HEALTHCHECK CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", "dist/index.js"]
