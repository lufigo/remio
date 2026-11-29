# remio

@AGENTS.md

> Účel a rozsah: [docs/PROJECT.md](docs/PROJECT.md) · Architektura: [docs/DESIGN.md](docs/DESIGN.md) · Sync: [docs/SYNC.md](docs/SYNC.md) · Datový model: [docs/DATA-MODEL.md](docs/DATA-MODEL.md) · Server: [docs/SERVER.md](docs/SERVER.md) · API: [api/openapi.yaml](api/openapi.yaml) · Rozhodnutí: [docs/decisions.md](docs/decisions.md) · Historie: [docs/history.md](docs/history.md)

## Stav projektu

**Aktualizováno:** 2026-11-29
**Fáze:** Server (etapy 1 až 7) a web hotové, čeká na nasazení a ověření naostro
**Cíl fáze:** Dokončit web, ověřit server proti skutečnému PocketID a push službám, pak Android, Mac a iPad.

### Rozpracováno
- [ ] Server etapy 1 až 7 jsou napsané a otestované (85 testů serveru, 10 webu), ale chybí ověření proti skutečnému PocketID, APNs a FCM a nasazení za Caddy s pravou doménou.
- [ ] Web je funkčně hotový (včetně opakování, sdílení, příloh, koše a administrace), ale neověřený na skutečné doméně s PocketID. Po nasazení projít „Zkušební prohlídku webu“ v `docs/OPERATIONS.md`.

### Další kroky
1. Ověřit server naostro: PocketID klient (web i nativní redirect), první přihlášení jako admin, push klíče APNs a FCM, Caddy s doménou, zkušební obnova ze zálohy (`docs/OPERATIONS.md`).
2. Web: hotový. Záměrně chybí ruční vysypání koše před 30 dny (kolidovalo by s D-015 a invalidovalo kurzory ostatních zařízení). Ověřit naostro po nasazení.
3. Doladit detaily: pravidla předběžné připomínky u opakování, úrovně priority. Formát `repeat_rule` je zapsaný v DATA-MODEL.md, parser chytrého zadání je vzor pro nativní klienty.
4. Pak Android, Mac a iPad (D-019), Apple UI tablet-first (D-040). Před nimi rozhodnout lokální DB klientů a knihovny HLC, UUIDv7 a fractional index pro Swift a Kotlin.
5. Rozhodnout otevřené: politika přijímání nových uživatelů, výchozí seznam při rychlém zadání, server push pro floating time, rotace podpisového klíče tokenů.
6. Design doplnit: iPhone varianta Apple, správa značek, tmavé varianty (viz milník o designu).

### Poslední milníky
- 2026-11-29 – Web přepsán podle designu (přihlášení, postranní panel, seznam, detail, administrace, panel sdílení), archiv vyřízených starších než 90 dní (`GET /archive`) a chytré zadání (D-043); server nasazen na weby-de za NPM, čeká na PocketID a doménu
- 2026-11-28 – Web dokončen pro v1 (kromě archivu starších než 90 dní a vysypání koše): priority a předběžná připomínka, počty podúkolů, vyřízené po měsících, hledání s filtrem, vzhled seznamu (barva, ikona) a barvy značek, přesouvání úkolů (tažení i Alt+šipky), nastavení s exportem, indikace chyby synchronizace, mobilní nabídka, administrace přepsaná do Svelte (`#/admin`), 42 testů webu
- 2026-11-28 – Web, čtvrtý řez: opakování úkolů (výpočet dalšího výskytu, splnění s `completion`, editor), správa značek a koš s obnovou; sync rozšířen o obnovu z koše (`restored`, D-042), server 91 testů, web 38
- 2026-11-28 – Web, třetí řez: sdílení seznamů (dialog členů, hledání uživatelů, odebrání a opuštění), přiřazení řešitele, přílohy (nahrání se SHA-256, stažení, smazání); server doplněn o `GET /lists/{id}/members`, 18 testů webu a 86 serveru
- 2026-11-28 – Web, druhý řez: značky (přidání k úkolu, filtr v postranním panelu), podúkoly v detailu, hledání přes seznamy, nastavení (jazyk, čas celodenních připomínek, oznámení), tmavý režim, 16 testů webu
- 2026-11-28 – Web: skeleton při úvodním načtení (zpožděný, bez bliknutí při rychlém načtení) a jemné animace (vstup řádku, detailu, dialogu a toastu přes `@starting-style`, stisk tlačítek); výstupy jsou okamžité, respektuje `prefers-reduced-motion`
- 2026-11-28 – Etapa 7 (provoz): úklid po 30 dnech, exporty (ZIP), zálohy a obnova ověřené round-tripem, Caddy profil `tls`, `docs/OPERATIONS.md`
- 2026-11-28 – Etapa 6: `/admin/*`, cookie přihlášení webu, stránky administrace a první řez webového klienta (Svelte 5 + Vite, D-041): přihlášení, seznamy, chytré seznamy, úkoly, detail, živé aktualizace přes SSE. Zbývá značky, členové, přílohy, opakování, podúkoly, hledání, koš, nastavení
- 2026-11-28 – Etapa 5 serveru (okamžitost) napsaná: SSE `/sync/events`, tichý push APNs/FCM s throttlingem, upozornění na přiřazení, plánovač; push proti skutečným službám neověřen
- 2026-11-28 – Etapa 4 serveru (sdílení a přílohy) napsaná: členové seznamů, hledání uživatelů, přílohy na disk s kontrolou SHA-256, 41 testů
- 2026-11-28 – Etapa 3 serveru (sync jádro) napsaná: push/pull, HLC po polích, tombstony, idempotence, simulátor klientů s orákulem (31 testů)
- 2026-11-28 – Etapa 2 serveru (auth) napsaná: OIDC PKCE přes openid-client, HS256 access token 15 min, otáčený refresh token s detekcí opakování, zařízení, `/me*`; proti skutečnému PocketID zatím neověřeno
- 2026-11-28 – Etapa 1 serveru hotová: pnpm monorepo, Fastify, config, Drizzle schéma + migrace, `/health`, Docker Compose (server + postgres)
- 2026-11-28 – Design doplněn o chybějící obrazovky Android a iPad layout (artefakt, export v `design/artifact/`)
- 2026-11-28 – Revize projektu (rizika, UX), zapsány D-035, D-037 až D-040
- 2026-11-28 – Zapsána specifikace syncu, datový model schválen (D-028 až D-031), OpenAPI a server navrženy (D-032 až D-034)
- 2026-11-28 – Hotový návrh designu: web, administrace a Android v artefaktu, původní HTML v `design/index.html`
- 2026-11-28 – Dohodnut funkční a technický rámec (D-001 až D-027)

### Důležité věci
- Rozsah v1 je velký (sdílení, přiřazování, přirozený jazyk, widgety, share extension). Při plánování rozdělit na etapy.
- iOS má limit 64 lokálních notifikací, klient plánuje jen okno nejbližších (server push jako záloha).
- Repo je git (větev main), na GitHubu `lufigo/remio`. Design je exportovaný do `design/artifact/`. Lokálně se testy a build pouští v dockeru, na GitHubu jen release workflow na tag `v*` (testy a image `amd64` do ghcr.io, D-044). Tag nikdy nevytvářej bez výslovného souhlasu majitele.
- Rizika: spolehlivost připomínek (iOS 64 slotů, tichý push, Android baterie), sync ve třech jazycích (sdílené testovací vektory), auto-založení účtů z PocketID a první přihlášený jako admin.
- Import z Apple Reminders zatím mimo plán (rozhodnout později).
- Design je v artefaktu [remio – návrh](https://claude.ai/artifact/G7u6CY93djfNkSDHm5bFKc) (stránky Android a Web, soubory v scratchpadu session, nejsou v repu). Soubor `design/index.html` je jen původní prototyp webu.
- Nepotvrzené návrhy v SERVER.md: access token 15 min a otáčený refresh token, členové do seznamu bez potvrzení, web přes cookie.
- Místní účty a registrace přijdou později, tlačítko v administraci je zatím vypnuté se štítkem Brzy.

### Klíčová platná rozhodnutí
- D-001 – Offline-first klienty
- D-002 – Nativní klienty (Swift, Kotlin)
- D-003 – Backend TypeScript + Postgres
- D-005 – Konflikty last-write-wins po polích
- D-006 – Připomínky: lokální plánování + server push
- D-009 – Floating time
- D-014 – Sync pull/push podle kurzoru + SSE
- D-017 – Auth OIDC PKCE přes PocketID, vlastní tokeny
- D-022 – Pouze TLS
- D-027 – Android dynamické barvy
- D-028 až D-030 – Sync: HLC, UUIDv7, globální `seq`
- D-031 – Datový model Postgres
- D-032 až D-034 – Fastify, Drizzle, Node.js + pnpm
- D-035 – Jediné datum úkolu, bez termínu
- D-041 – Web: Svelte 5 + Vite + TypeScript
- D-040 – iPad primární pro vzhled a rozložení, pořadí klientů dle D-019
- D-037 – Plný resync nevzkřísí smazané záznamy
- D-044 – Release image na ghcr.io jen na tag a po souhlasu
- D-042 – Smazání jde přes koš (skutečná obnova), konečné až po 30 dnech
- D-038 – NLP, widgety, share extension a přílohy do v1.1
- D-039 – Požádat o Critical Alerts včas

## Údržba dokumentace

Tento projekt používá skill `project-docs`. Během práce:

- Když s uživatelem **rozhodneme** něco, co ovlivní budoucí práci (technologie, architektura, datový model, rozsah, konvence), zapiš to hned do `docs/decisions.md` jako nové D-xxx a přidej odkaz do „Klíčová platná rozhodnutí“. Návrh, který uživatel nepotvrdil, není rozhodnutí.
- Když **dokončíme milník**, zapiš ho do „Poslední milníky“.
- Když narazíš na **riziko, bloker nebo dočasné řešení**, přidej ho do „Důležité věci“.
- Nový příkaz nebo konvenci zapiš do `AGENTS.md`, změnu architektury do `docs/DESIGN.md`.
- Na konci většího bloku práce (nebo když se uživatel loučí) nabídni `/project-docs sync`.
