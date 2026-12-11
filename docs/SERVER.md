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
web/                        – webový klient a administrace (zatím jen administrace, prostý JS bez buildu, servíruje ho server z WEB_DIR)
```

## Přihlášení a tokeny (návrh k potvrzení)
1. Klient otevře systémový prohlížeč na PocketID (PKCE) podle `GET /auth/config`.
2. Po návratu pošle `code` + `code_verifier` na `POST /auth/token`. Server kód ověří u PocketID (OIDC discovery), najde nebo založí uživatele podle `sub` a první uživatel dostane roli admin.
3. Server založí zařízení a vydá **access token** (krátký, 15 min, podepsaný) a **refresh token** (náhodný, ukládá se jen jeho hash, otáčí se při každém použití, vázaný na zařízení).
4. Odhlášení nebo blokace nastaví `revoked_at`, další refresh selže.
5. Web používá cookie místo tokenů v JS (implementováno): `GET /auth/web/login` přesměruje na PocketID (PKCE, `state` a `code_verifier` v krátkém podepsaném cookie `remio_login`, SameSite=Lax kvůli návratu z IdP), `GET /auth/web/callback` vymění kód, založí zařízení `web` a nastaví `remio_at` (Path=/api) a `remio_rt` (Path=/api/v1/auth), obě `HttpOnly; SameSite=Strict` a `Secure` při https. Nebezpečné metody s cookie vyžadují hlavičku `X-Remio-Csrf: 1`. Obnovení: `POST /auth/refresh` bez těla. Návratová adresa je jen relativní cesta. V PocketID musí být povolený redirect `PUBLIC_URL/api/v1/auth/web/callback`.

## Konfigurace (env)
| Proměnná | Účel |
|---|---|
| `DATABASE_URL` | Postgres |
| `PUBLIC_URL` | veřejná adresa (https), pro odkazy a OIDC |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_NAME` | volitelný OIDC poskytovatel (PocketID, Keycloak, …), bez nich jen místní účty (D-075; `OIDC_NAME` a volitelnost zatím neimplementované) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` | volitelné, pozvánky, ověření e-mailu a zapomenuté heslo (D-075, plán) |
| `TOKEN_SIGNING_KEY` | podepisování access tokenů |
| `DATA_DIR` | přílohy na disku |
| `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_KEY_FILE`, `APNS_BUNDLE_ID` | push Apple (D-021) |
| `FCM_SERVICE_ACCOUNT_FILE` | push Google |
| `MAX_ATTACHMENT_BYTES` | výchozí 26214400 (25 MB, D-008) |
| `WEB_DIR` | statické soubory webu a administrace, v imagi `/app/web` |

Tajemství se nikdy nedávají do repa (AGENTS.md).

## Místní účty (D-075, plán)
1. **Schéma a migrace:** `users` dostane `oidc_issuer` (stávajícím se doplní `OIDC_ISSUER`, unikátní je dvojice vydavatel a `sub`), `email` (malými písmeny, unikátní, u OIDC z claimu `email`), `password_hash` (Argon2id), `email_verified_at`. Tabulka `auth_tokens` (druh pozvánka, reset, ověření; jen hash, platnost, jednorázové). Nastavení instance v DB: registrace, ověřování e-mailu, místní účty zapnuté.
2. **Konfigurace:** OIDC volitelný (všechny tři proměnné, nebo žádná) a `OIDC_NAME`, volitelné SMTP. `/auth/config` vrátí `oidc` (název, vydavatel, client id, nebo nic), `registration`, `local`.
3. **API:** `POST /auth/login` (nativní: tokeny a zařízení, web: cookie), `POST /auth/register`, `POST /auth/invite/accept`, `POST /auth/password/forgot`, `POST /auth/password/reset`, `POST /auth/verify`. `/me`: změna hesla (odhlásí ostatní zařízení), změna jména. Admin: pozvánka, odkaz na reset hesla, přepínače. První uživatel je admin, registrace je otevřená, dokud žádný není. OIDC přihlášení odmítne e-mail, který už má místní účet (`409 email_taken`). Limity rychlosti na účet i IP, dočasné zablokování po opakovaných chybách, odpovědi bez rozdílu časování (hash i pro neznámý e-mail).
4. **Web:** přihlášení e-mailem a heslem a tlačítko OIDC, registrace, pozvánka, zapomenuté a nové heslo, ověření e-mailu, změna hesla v Nastavení, administrace (přepínače, pozvat, odkaz na reset, upozornění bez SMTP).
5. **Android:** stejné obrazovky nativně, OIDC dál přes AppAuth.
6. **OpenAPI, testy (integrační s Postgresem), `security-audit`, nasazení:** na weby-de zůstává PocketID jako OIDC pro majitele, místní účty pro ostatní.

## Bezpečnostní minimum
- Pouze HTTPS za reverse proxy (Caddy), HSTS (D-022). Server sám naslouchá jen na interní síti.
- Validace všech vstupů Zod schématy, limity těla (JSON 1 MB, příloha 25 MB), rate limit na `/auth/*` a `/sync/push`.
- Autorizace u každé entity podle členství v `list_members`, nikdy podle `list_id` z těla bez kontroly.
- `storage_key` příloh se generuje na serveru, nikdy nejde z klienta. Download jen přes API.
- Strukturované logy bez obsahu úkolů a tokenů.

## Provoz
- `docker-compose.yml`: `server`, `postgres`, `caddy`. Volume pro `DATA_DIR` a pro databázi.
- Migrace se spouští při startu (`drizzle-kit migrate`), s kontrolou verze.
- Plánovač (v procesu): úklid po 30 dnech každých 6 hodin (D-015, `jobs/cleanup.ts`), denní kontrola klíčů push pro stav v administraci. Provozní návod: [OPERATIONS.md](OPERATIONS.md).
- Zálohy: `ops/backup.sh` a `ops/restore.sh` (D-025). TLS: Caddy v profilu `tls`, `ops/Caddyfile`.

## Testování
- Vitest pro jednotky (HLC, fractional index, opakování).
- Integrační testy proti reálnému Postgresu (Testcontainers) pro auth, sync a oprávnění.
- **Simulátor syncu**: několik virtuálních klientů s řízenými hodinami a pořadím doručení, ověřuje konvergenci, idempotenci, tombstony a `cursor_expired` (AGENTS.md vyžaduje test u každé změny syncu).

## Archiv (D-024)
`GET /archive?list_id=&before=&limit=` vrací vyřízené úkoly starší než 90 dní z členských seznamů, od nejnovějšího, mimo kurzor syncu (jen ke čtení). Web je ukazuje ve Vyřízených po „Načíst starší vyřízené“, viz [SYNC.md](SYNC.md).

## Administrace (etapa 6)
`/admin/*` smí jen role `admin` (kontrola z databáze při každém požadavku, změna role platí hned). `GET /admin/stats` (počty, přílohy, disk, stav služeb api/database/idp/apns/fcm, úklid k provedení, poslední sync), `GET`/`PATCH /admin/users` (role, blokace; nikdy nelze odebrat posledního aktivního admina, `409 last_admin`; blokace zavře otevřené SSE), `GET /admin/devices`, `DELETE /admin/devices/{id}`. `POST /admin/cleanup` spustí úklid hned (202), `GET /lists/{id}/members` vrací členy se jmény (jen člen), `GET /admin/export` je úplný export, `GET /me/export` export vlastních dat (ZIP s `data.json` a přílohami). Stránky administrace jsou na `/admin/`, CSP bez inline kódu, texty cs/en.

## Etapy
1. **Základ:** monorepo, Fastify, config, Drizzle schéma a migrace, `/health`, Docker.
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
