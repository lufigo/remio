# remio

Self-hosted aplikace na úkoly a připomínky ve stylu Apple Reminders. Vlastní server ukládá data a synchronizuje je mezi zařízeními, klienty fungují offline-first.

## Co umí

- Úkoly s poznámkou, datem a časem, naléhavostí, vlajkou, prioritou, opakováním a předběžnou připomínkou, podúkoly, značky a přílohy.
- Seznamy včetně sdílených (vlastník a členové, přiřazování úkolů), smart seznamy Dnes, Naplánované, Vše, Naléhavé a Vyřízené.
- Koš s obnovou, smazané položky se definitivně odstraní po 30 dnech.
- Synchronizace po polích (HLC, last-write-wins), živé aktualizace přes SSE a tichý push.
- Webový klient a administrace (uživatelé, zařízení, zálohy, export), česky a anglicky.
- Přihlášení přes OIDC (PocketID), komunikace jen přes HTTPS.

## Stav

| Část | Stav |
|---|---|
| Server (`server/`) | hotový, otestovaný, čeká na ověření proti skutečnému PocketID a push službám |
| Web (`web/`) | funkčně hotový pro v1 |
| Apple (iPad, iPhone, Mac) a Android | zatím nezačato |

Podrobně v [CLAUDE.md](CLAUDE.md).

## Technologie

TypeScript, Fastify, Drizzle a Postgres na serveru, Svelte 5 a Vite na webu, pnpm monorepo. Připravované klienty: SwiftUI a Kotlin/Compose.

## Rychlý start

Vše běží v Dockeru, lokální Node ani pnpm není potřeba.

```bash
cp .env.example .env   # doplň PUBLIC_URL, OIDC_* a hesla
docker compose up -d --build
curl localhost:3000/health
```

Server poslouchá na `127.0.0.1:3000`. Za reverzní proxy na jiném stroji nastav `REMIO_BIND=<ip>:<port>` a `TRUST_PROXY=true`, TLS řeší proxy. V PocketID musí mít klient redirect `PUBLIC_URL/api/v1/auth/web/callback`. První přihlášený uživatel se stává administrátorem.

Testy a kontroly:

```bash
docker run --rm -v "$PWD":/app -w /app node:22-alpine sh -c 'corepack enable && pnpm install --frozen-lockfile && pnpm -r typecheck && pnpm --filter @remio/web check && pnpm -r test'
```

Zálohy, obnova, TLS a zkušební prohlídka webu jsou v [docs/OPERATIONS.md](docs/OPERATIONS.md).

## Struktura

```
server/    API, sync, auth, migrace
web/       webový klient a administrace
api/       OpenAPI spec
design/    export návrhu
docs/      dokumentace
ops/       zálohy, obnova, Caddy
```

## Dokumentace

[Účel a rozsah](docs/PROJECT.md) · [Architektura](docs/DESIGN.md) · [Sync](docs/SYNC.md) · [Datový model](docs/DATA-MODEL.md) · [Server](docs/SERVER.md) · [API](api/openapi.yaml) · [Rozhodnutí](docs/decisions.md) · [Provoz](docs/OPERATIONS.md)

Pravidla pro práci v repozitáři jsou v [AGENTS.md](AGENTS.md).
