# remio

Self-hosted multiplatformní aplikace na úkoly a připomínky ve stylu Apple Reminders. Vlastní server ukládá data a synchronizuje je mezi zařízeními, klienty fungují offline-first. Cílové platformy: web, Android, iPhone, iPad, Mac, Windows a Linux. Projekt je v aktivním vývoji.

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
| Server (`server/`) | hotový a nasazený, přihlášení přes PocketID funguje, push (FCM a APNs) čeká na ověření |
| Web (`web/`) | funkčně hotový pro v1 |
| Android (`remio-android/`) | vydaná, [remio v Google Play](https://play.google.com/store/apps/details?id=cz.remio.app), APK a AAB také v [GitHub Release](https://github.com/lufigo/remio/releases) (sync, připomínky, kalendář, poznámky, push) |
| Apple (`apple/`: iPhone, iPad, Mac) | hotový, iPhone, iPad i Mac odeslané do App Storu jako jedna submission (SwiftUI, úkoly i poznámky); Mac navíc jako notarizovaný DMG s automatickými aktualizacemi (Sparkle) v GitHub Release (`mac-vX.Y.Z`) |
| Windows a Linux | plánováno (D-052), technologie se teprve rozhodne |

Podrobně v [CLAUDE.md](CLAUDE.md).

## Technologie

TypeScript, Fastify, Drizzle a Postgres na serveru, Svelte 5 a Vite na webu, pnpm monorepo. Klienty: Kotlin/Compose (Android), SwiftUI (Apple: iPhone, iPad, Mac), Windows a Linux (plánováno).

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
remio-android/  klient pro Android (Kotlin, Compose)
apple/     klient pro iPhone, iPad a Mac (SwiftUI)
web/       webový klient a administrace
api/       OpenAPI spec
design/    export návrhu
docs/      dokumentace
ops/       zálohy, obnova, Caddy
```

## Dokumentace

[Účel a rozsah](docs/PROJECT.md) · [Architektura](docs/DESIGN.md) · [Sync](docs/SYNC.md) · [Datový model](docs/DATA-MODEL.md) · [Server](docs/SERVER.md) · [API](api/openapi.yaml) · [Rozhodnutí](docs/decisions.md) · [Provoz](docs/OPERATIONS.md)

Pravidla pro práci v repozitáři jsou v [AGENTS.md](AGENTS.md).

## Licence

remio je open source pod licencí [GNU AGPL v3](LICENSE) (`AGPL-3.0-only`) s [výjimkou](LICENSE-EXCEPTION.md) pro propojení s knihovnami Firebase a Google Play services a se systémovými frameworky Applu. Kód můžete používat, upravovat a šířit; kdo upravený server nebo aplikaci zpřístupní dalším lidem, musí jim zpřístupnit i upravený zdrojový kód. Aplikace v Google Play a App Storu jsou zdarma.
