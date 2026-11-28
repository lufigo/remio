# remio – specifikace serveru

Stack podle D-032 až D-034: Node.js LTS, pnpm workspaces, Fastify, Zod, Drizzle ORM, Postgres. API kontrakt: [api/openapi.yaml](../api/openapi.yaml), sync: [SYNC.md](SYNC.md), model: [DATA-MODEL.md](DATA-MODEL.md).

## Struktura repa a serveru
```
pnpm-workspace.yaml
package.json                – skripty nad celým monorepem
api/openapi.yaml            – exportovaná specifikace (generuje se ze Zod)
server/
  src/
    app.ts                  – složení Fastify, pluginy, routy
    config.ts               – načtení a validace env (Zod), padá při chybě
    db/schema.ts            – Drizzle schéma (DATA-MODEL.md)
    db/migrations/          – SQL z drizzle-kit
    plugins/                – auth, rate limit, chyby, bezpečnostní hlavičky
    modules/
      auth/                 – OIDC (PKCE), tokeny, zařízení
      me/                   – profil, předvolby, zařízení, export
      sync/                 – push, pull, SSE, archiv
      lists/                – členové seznamů, hledání uživatelů
      attachments/          – upload a download souborů
      admin/                – statistiky, uživatelé, zařízení, export, úklid
    lib/                    – hlc.ts, uuid.ts, fractional index, push/(apns, fcm)
    jobs/                   – cleanup.ts (úklid po 30 dnech), plánovač
  test/                     – vitest, simulátor klientů syncu
web/                        – webový klient a administrace
```

## Přihlášení a tokeny (návrh k potvrzení)
1. Klient otevře systémový prohlížeč na PocketID (PKCE) podle `GET /auth/config`.
2. Po návratu pošle `code` + `code_verifier` na `POST /auth/token`. Server kód ověří u PocketID (OIDC discovery), najde nebo založí uživatele podle `sub` a první uživatel dostane roli admin.
3. Server založí zařízení a vydá **access token** (krátký, 15 min, podepsaný) a **refresh token** (náhodný, ukládá se jen jeho hash, otáčí se při každém použití, vázaný na zařízení).
4. Odhlášení nebo blokace nastaví `revoked_at`, další refresh selže.
5. Web používá stejný tok s cookie `HttpOnly; Secure; SameSite=Strict` místo tokenů v JS.

## Konfigurace (env)
| Proměnná | Účel |
|---|---|
| `DATABASE_URL` | Postgres |
| `PUBLIC_URL` | veřejná adresa (https), pro odkazy a OIDC |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | PocketID |
| `TOKEN_SIGNING_KEY` | podepisování access tokenů |
| `DATA_DIR` | přílohy na disku |
| `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_KEY_FILE`, `APNS_BUNDLE_ID` | push Apple (D-021) |
| `FCM_SERVICE_ACCOUNT_FILE` | push Google |
| `MAX_ATTACHMENT_BYTES` | výchozí 26214400 (25 MB, D-008) |

Tajemství se nikdy nedávají do repa (AGENTS.md).

## Bezpečnostní minimum
- Pouze HTTPS za reverse proxy (Caddy), HSTS (D-022). Server sám naslouchá jen na interní síti.
- Validace všech vstupů Zod schématy, limity těla (JSON 1 MB, příloha 25 MB), rate limit na `/auth/*` a `/sync/push`.
- Autorizace u každé entity podle členství v `list_members`, nikdy podle `list_id` z těla bez kontroly.
- `storage_key` příloh se generuje na serveru, nikdy nejde z klienta. Download jen přes API.
- Strukturované logy bez obsahu úkolů a tokenů.

## Provoz
- `docker-compose.yml`: `server`, `postgres`, `caddy`. Volume pro `DATA_DIR` a pro databázi.
- Migrace se spouští při startu (`drizzle-kit migrate`), s kontrolou verze.
- Plánovač (v procesu): denní úklid (D-015), pravidelná kontrola certifikátu a klíčů push pro stav v administraci.
- Zálohy: dokumentovaný postup (D-025).

## Testování
- Vitest pro jednotky (HLC, fractional index, opakování).
- Integrační testy proti reálnému Postgresu (Testcontainers) pro auth, sync a oprávnění.
- **Simulátor syncu**: několik virtuálních klientů s řízenými hodinami a pořadím doručení, ověřuje konvergenci, idempotenci, tombstony a `cursor_expired` (AGENTS.md vyžaduje test u každé změny syncu).

## Etapy
1. **Základ:** monorepo, Fastify, config, Drizzle schéma a migrace, `/health`, CI, Docker.
2. **Auth:** OIDC PKCE, tokeny, zařízení, `/me`.
3. **Sync jádro:** seznamy, úkoly, push a pull, HLC, tombstony, simulátor.
4. **Sdílení a přílohy:** členové, oprávnění, upload a download.
5. **Okamžitost:** SSE, push APNs a FCM, plánovač.
6. **Administrace a web:** `/admin/*`, webový klient.
7. **Provoz:** úklid, exporty, dokumentace zálohování.

## Otevřené otázky
- Podpisový algoritmus access tokenů (EdDSA, nebo HMAC) a rotace klíče.
- Knihovna pro OIDC na serveru (`openid-client`).
- Způsob exportu OpenAPI ze Zod (fastify-zod-openapi) a generátory klientů pro Swift a Kotlin.
