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
4. Odhlášení nebo blokace nastaví `revoked_at`, další refresh selže. Zařízení se zruší jako ukradené, jen když přijde přesně ten refresh token, který se otočil naposledy (`prev_refresh_token_hash`). Vymyšlený token se známým id zařízení jen vrátí 401. Zařízení si pamatuje způsob a čas přihlášení (`sign_in`, `signed_in_at`): první heslo OIDC účtu jde nastavit jen do 10 minut po přihlášení přes OIDC na tom zařízení (`403 reauth_required`).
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
| `UNIFIEDPUSH_ALLOW_HOSTS` | hosty UnifiedPush, které smí být na privátní adrese (D-086) |
| `PUSH_RELAY_TOKEN`, `PUSH_RELAY_URL` | push přes relay pro platformu bez vlastních klíčů (D-084), výchozí URL `https://push.remio.bitori.cz` |
| `MAX_ATTACHMENT_BYTES` | výchozí 26214400 (25 MB, D-008) |
| `WEB_DIR` | statické soubory webu a administrace, v imagi `/app/web` |

Tajemství se nikdy nedávají do repa (AGENTS.md).

## Místní účty (D-075)
Server a web jsou hotové (2026-12-11), Android a Apple zatím ne.
- **Schéma (migrace 0017):** `users` má `oidc_issuer` a `oidc_sub` (unikátní dvojice, obojí volitelné), `email` (malými písmeny, unikátní), `email_verified_at`, `password_hash` (Argon2id přes `@node-rs/argon2`, 19 MiB, 2 průchody), `failed_logins`, `failed_since`, `locked_until`. Migrace 0018 přidala `login_failures` (chybná hesla podle účtu a adresy klienta). Stávajícím OIDC účtům doplní server při startu `oidc_issuer` z `OIDC_ISSUER`. Tabulka `auth_tokens` drží jednorázové odkazy (`invite` 7 dní, `reset` a `verify` 24 h) jen jako SHA-256 hash, nový odkaz stejného druhu ruší starší nepoužitý.
- **Nastavení instance** v `app_settings`: `auth_local` (výchozí zapnuto), `auth_registration` a `auth_verify_email` (výchozí vypnuto). Bez OIDC jsou místní účty vždy zapnuté, bez SMTP je ověřování vždy vypnuté.
- **Konfigurace:** `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` všechny, nebo žádná; `OIDC_NAME` (text tlačítka, výchozí „SSO“); `SMTP_HOST`, `SMTP_PORT` (587), `SMTP_USER` a `SMTP_PASSWORD` spolu, `SMTP_FROM`. Port 465 je TLS hned, jiný musí umět STARTTLS (D-022). OIDC scope je `openid profile email`, e-mail se bere jen s `email_verified: true`. E-mail projde jen v prostém tvaru (bez uvozovek, závorek a čárek, domény s diakritikou jen jako `xn--`).
- **API:** `POST /auth/login`, `/auth/register`, `/auth/invite/check`, `/auth/invite/accept`, `/auth/password/forgot`, `/auth/password/reset`, `/auth/verify`, `/auth/verify/resend`; `POST /me/password`, `PATCH /me` s `display_name`; admin `GET`/`PATCH /admin/auth`, `GET`/`POST /admin/invites`, `DELETE /admin/invites/{id}`, `POST /admin/users/{id}/reset-link`. Detaily v `api/openapi.yaml`. S polem `device` vrací tokeny (nativní klient), bez něj nastaví cookie a chce `X-Remio-Csrf` (web).
- **Ochrana:** chybné heslo i neznámý e-mail dávají `401 invalid_credentials` a vždy proběhne ověření Argon2 (u neznámého proti náhradnímu hashi). Po 5 chybách z jedné adresy je tahle adresa pro daný účet 15 minut zamčená (se stejnou odpovědí), takže cizí člověk nezamkne majitele. Po 100 chybách za hodinu ze všech adres dohromady se na 15 minut zamkne celý účet. Počítadla se mění jedním příkazem v databázi, souběžné pokusy se započítají všechny (`auth/throttle.ts`), staré záznamy maže úklid. `blocked` a `email_unverified` se ukážou jen po správném hesle. Zapomenuté heslo a nové ověření vrací vždy 202 a e-mail odchází mimo odpověď. Nové heslo z odkazu odhlásí všechna zařízení, změna v Nastavení ostatní a zneplatní dřív vydané odkazy na nové heslo. Obojí ruší zámky účtu. Limit rychlosti je dál `AUTH_RATE_LIMIT_MAX` na IP.
- **Odkazy** mají token ve fragmentu (`/#/invite/…`, `/#/reset/…`, `/#/verify/…`), takže se nedostane do logů ani do hlavičky Referer.
- **OIDC:** identita je vydavatel a `sub`. Nový OIDC účet s e-mailem, který už patří jinému účtu, dostane `409 email_taken` (web ho ukáže na přihlášení). OIDC účty se zakládají i s vypnutou registrací, přístup řídí poskytovatel. `/auth/config` vrací `oidc`, `local`, `registration`, `mail`, `setup` a kvůli Androidu 0.1.x i staré `issuer`, `client_id`, `scopes`.
- **Bezpečnostní kontrola** (2026-12-11, jen zdroje): opravené zamykání cizího účtu, obcházení zámku souběhem, odkazy po změně hesla, neověřený OIDC e-mail a volný tvar e-mailu. Zůstává: dokud server nemá účet, může se kdokoli registrovat jako admin (D-075); po vypnutí místních účtů zůstanou jejich zařízení přihlášená.
- **Hotovo:** integrační testy proti Postgresu prošly (191 testů, 2026-12-11), Android má přihlášení heslem, registraci, zapomenuté heslo, OIDC tlačítko a účet se změnou hesla (`docs/ANDROID.md`).
- **Nasazeno** na weby-de 2026-12-11 (image postavený na serveru z `main`). **Zbývá:** ověřit přihlášení přes PocketID, případně nastavit SMTP (`OIDC_NAME=PocketID` je nastavené).

## Smazání účtu (D-069)
`DELETE /me` (2026-12-11, `server/src/modules/me/delete.ts`) smaže účet hned, v jedné transakci:
- **Seznamy:** sdílený seznam, který uživatel vlastní, přejde na nejdéle připojeného člena (`joined_at`), ten dostane roli `owner` se serverovým HLC. Uživatel pak ze všech seznamů odejde jako přes `DELETE /lists/{id}/members/{userId}` (tombstone členství, zrušené přiřazení, `list_removals`). Nesdílené seznamy se smažou fyzicky i s úkoly, štítky, splněními a přílohami (soubory hned z disku), bez koše a bez 30 dní tombstonů, protože je žádný jiný klient neviděl.
- **Poznámky:** sdílená kolekce přejde na člena, přednost má editor, pak nejstarší účet (`note_members` čas připojení nemá). Definice vlastností, které kolekce používá, přejdou s ní (globální se změní na připojenou k té kolekci), pokud nový vlastník nemá vlastnost stejného jména. Nesdílená kolekce se smaže i se soubory, a to i když jednotlivé poznámky z ní byly sdílené jednotlivě. Členství a sdílení jinde se smažou, veřejné odkazy uživatele se zneplatní.
- **Účet:** všechna zařízení se odhlásí (bez push tokenů a jmen), smažou se jednorázové odkazy a zámky přihlášení. Řádek `users` zůstane jako anonymní záznam se stavem `deleted` a jménem „Deleted account“ (bez e-mailu, hesla, OIDC identity a předvoleb), protože na něj odkazují sdílené úkoly, poznámky a komentáře. Administrace ho nezobrazuje ani nepočítá. Přihlášení stejnou identitou založí nový prázdný účet.
- **Potvrzení:** účet s heslem musí poslat `password` (jinak `403 wrong_password`), OIDC účet potvrzuje jen v aplikaci. Poslední aktivní administrátor dostane `409 last_admin`.
- **Klienty:** web (Nastavení → Účet → Smazat účet, dialog s exportem dat, hláška pro posledního administrátora s odkazem do Uživatelů, po smazání obrazovka „Účet je smazaný“) a Android (Účet → Smazat účet). Zbývá Apple klient (Apple krok 6).

## Bezpečnostní minimum
- Pouze HTTPS za reverse proxy (Caddy), HSTS (D-022). Server sám naslouchá jen na interní síti.
- Validace všech vstupů Zod schématy, limity těla (JSON 1 MB, příloha 25 MB), rate limit na `/auth/*` a `/sync/push`.
- Autorizace u každé entity podle členství v `list_members`, nikdy podle `list_id` z těla bez kontroly.
- `storage_key` příloh se generuje na serveru, nikdy nejde z klienta. Download jen přes API.
- Strukturované logy bez obsahu úkolů a tokenů.
- CalDAV server `/dav/` (D-105): jediné místo s Basic auth, přijímá jen hesla pro aplikace (ne heslo účtu ani tokeny), server drží jejich SHA-256. Tělo WebDAV nejvýš 2 MB, rate limit 1200 požadavků za minutu, po 30 chybných přihlášeních z jedné IP 429 na 15 minut. Zápisy jdou přes sync engine se stejnými kontrolami rolí jako push. Detaily v `docs/CALENDAR.md` (Postup etapy 3).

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
`/admin/*` smí jen role `admin` (kontrola z databáze při každém požadavku, změna role platí hned). `GET /admin/stats` (počty, přílohy, disk, stav služeb api/database/idp, karta Upozornění podle D-114, úklid k provedení, poslední sync), `POST /admin/push/check` (ověří klíče a relay hned), `GET`/`PATCH /admin/users` (role, blokace; nikdy nelze odebrat posledního aktivního admina, `409 last_admin`; blokace zavře otevřené SSE), `GET /admin/devices`, `DELETE /admin/devices/{id}`. `POST /admin/cleanup` spustí úklid hned (202), `GET /lists/{id}/members` vrací členy se jmény (jen člen), `GET /admin/export` je úplný export, `GET /me/export` export vlastních dat (ZIP s `data.json` a přílohami). Stránky administrace jsou na `/admin/`, CSP bez inline kódu, texty cs/en.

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
