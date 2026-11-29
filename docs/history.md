# Historie projektu

Archiv dokončených milníků a uzavřených plánů. Nejnovější nahoře. Plní ho `/project-docs sync` z `CLAUDE.md`.

<!-- - YYYY-MM-DD – <milník> -->
- 2026-11-28 – Server (etapy 1 až 7) a web v1 napsané a otestované, rozhodnutí D-001 až D-042 (podrobnosti v řádcích níže)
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
