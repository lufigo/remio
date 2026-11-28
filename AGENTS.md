# AGENTS.md

Pravidla pro AI agenty i lidi pracující v tomto repozitáři. Stav projektu je v `CLAUDE.md`, účel v `docs/PROJECT.md`, architektura v `docs/DESIGN.md`.

## Přehled
remio – aplikace na úkoly a připomínky ve stylu Apple Reminders. Server (API + administrace) v TypeScriptu, offline-first nativní klienty (Swift, Kotlin). Repo je zatím prázdné, začíná se serverem.

## Struktura repa (plánovaná, monorepo)
```
server/    – API (Fastify), sync, auth, Postgres migrace (Drizzle)
web/       – webový klient a administrace
api/       – OpenAPI spec (zdroj pravdy) a generované klienty
apple/     – SwiftUI klient (iPad, iPhone, Mac)
android/   – Kotlin/Compose klient
docs/      – projektová dokumentace
```

## Příkazy
Vše běží v dockeru, lokální Node ani pnpm není potřeba.
- `cp .env.example .env` (jednou), pak `docker compose up -d --build` – server na `127.0.0.1:3000`, migrace se spustí při startu
- `curl localhost:3000/health`
- Testy a kontroly (server i web): `docker run --rm -v "$PWD":/app -w /app node:22-alpine sh -c 'corepack enable && pnpm install --frozen-lockfile && pnpm -r typecheck && pnpm --filter @remio/web check && pnpm -r test'`
- Integrační testy auth potřebují Postgres: `docker compose up -d postgres`, jednou `docker compose exec postgres psql -U remio -c 'create database remio_test'`, pak do příkazu výše přidej `--network remio_default -e TEST_DATABASE_URL=postgres://remio:<heslo>@postgres:5432/remio_test` (bez proměnné se přeskočí)
- Web (`web/`, Svelte 5 + Vite, D-041) se staví v Docker image (`pnpm --filter @remio/web build`) a servíruje ho server z `WEB_DIR`; statická administrace je v `web/public/admin`. Dev: `pnpm --filter @remio/web exec vite` s proxy na server na :3000
- Zálohy: `./ops/backup.sh`, obnova `./ops/restore.sh <db> <data> --yes`, TLS `docker compose --profile tls up -d`; vše v `docs/OPERATIONS.md`
- Nová migrace po změně `server/src/db/schema.ts`: stejný kontejner s `pnpm --filter @remio/server db:generate`

## Konvence
- Kód, identifikátory a komentáře anglicky; dokumentace česky; UI česky a anglicky (i18n klíče od začátku).
- API kontrakt vzniká v OpenAPI (Zod schémata na serveru), klienty se generují, nepíšou ručně.
- Čas připomínky je floating (místní čas bez pásma), viz D-009.
- Commity: _(doplnit)_

## Testování
- Sync a opakování (recurrence) jsou netriviální logika, každá změna musí mít test.

## Nedělat
- Neukládat tajemství do repa (použij `.env`, který je v `.gitignore`). Patří sem klíče APNs/FCM a OIDC secret.
- Nepřipouštět nešifrované spojení klient–server (jen HTTPS/TLS, viz D-022).
- Nemazat tombstony před 30 dny ani přílohy mimo pravidla z D-015.
