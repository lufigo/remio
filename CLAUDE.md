# remio

@AGENTS.md

> Účel a rozsah: [docs/PROJECT.md](docs/PROJECT.md) · Architektura: [docs/DESIGN.md](docs/DESIGN.md) · Sync: [docs/SYNC.md](docs/SYNC.md) · Datový model: [docs/DATA-MODEL.md](docs/DATA-MODEL.md) · Server: [docs/SERVER.md](docs/SERVER.md) · API: [api/openapi.yaml](api/openapi.yaml) · Rozhodnutí: [docs/decisions.md](docs/decisions.md) · Historie: [docs/history.md](docs/history.md)

## Stav projektu

**Aktualizováno:** 2026-12-07
**Fáze:** Server (etapy 1 až 7) a web hotové a nasazené na weby-de, vydání image na ghcr.io rozběhnuté
**Cíl fáze:** Dokončit vydání a ověřit server naostro (push APNs a FCM, obnova ze zálohy), pak Android, Mac a iPad.

### Rozpracováno
- [ ] Vydání `v0.1.1` je hotové (2026-11-29): image `ghcr.io/lufigo/remio` je veřejný a má `linux/amd64` i `linux/arm64`, tagy `0.1.1`, `0.1` a `latest` (`0.1.0` je jen amd64). Zbývá přepnout weby-de na `docker compose pull`.
- [ ] Organizace `lufigo` (jen UI): 2FA, rozpočet 0 $ pro Actions a Packages, seznam povolených akcí (GitHub a `docker/*`).
- [ ] Ověření naostro: push APNs a FCM, zkušební obnova ze zálohy, „Zkušební prohlídka webu“ v `docs/OPERATIONS.md`, SSE přes NPM.

### Další kroky
1. Na weby-de přejít z buildu ze zdrojáků na `docker compose pull && up -d` z ghcr.io (D-044, `docs/OPERATIONS.md`).
2. Ověřit server naostro: push klíče APNs a FCM, nativní redirect PocketID, zkušební obnova ze zálohy.
3. Design artefakt: Android má i oprávnění, chyby přihlášení, přílohy, členské menu, prázdné stavy, značky, chytré zadání, podúkoly, English a tablet/foldable; web a administrace mají ikony Tabler. Zbývá iPhone varianta Apple a ověřit nové obrazovky vizuálně.
4. Pak Android, Mac a iPad (D-019), později Windows a Linux (D-052, technologie se rozhodne před zahájením), Apple UI tablet-first (D-040). Před nimi rozhodnout lokální DB klientů a knihovny HLC, UUIDv7 a fractional index pro Swift a Kotlin. Parser chytrého zadání (`web/src/lib/smart.ts`) a formát `repeat_rule` jsou vzor.
5. Rozhodnout otevřené: politika přijímání nových uživatelů, výchozí seznam při rychlém zadání, server push pro floating time, rotace podpisového klíče tokenů.
6. Volitelně web: gesta na mobilu (tažení panelu, podržení řádku pro menu), testy komponent nebo e2e, PNG ikona pro iOS (`apple-touch-icon`), přechod na novější Node (image `node:26` nemá corepack).

### Poslední milníky
- 2026-12-07 – Android: rozložení pro skládací telefon (D-053): uvnitř na šířku seznam a detail, na výšku detail jako panel zprava, seznamy se vysouvají z lišty, venku jako telefon; ověřeno na emulátoru, desky v designovém artefaktu
- 2026-12-01 – Dokumentace: záměr udělat i klienty pro Windows a Linux (D-052, technologie otevřená), README a popis repa jako multiplatformní projekt v aktivním vývoji
- 2026-11-30 – Vydání: jediný workflow `release.yml` místo `image.yml` a `android.yml` (D-051): jedno schválení, server i podepsaný Android do jednoho GitHub Release, podpisové secrets v environmentu `release` (schvalují se spolu s `gate` jedním kliknutím); opraven chybný zápis `google-services.json` v Android workflow. Necommitnuto, zatím nespuštěno (tag čeká na souhlas)
- 2026-11-30 – Android: push přes FCM (projekt Firebase `remio-f5567`): registrace tokenu na serveru, tichý push spustí sync, kanál pro přiřazené úkoly; `google-services.json` mimo repo, pro release secret `ANDROID_GOOGLE_SERVICES_JSON`. Na serveru musí složka `/opt/remio/secrets` patřit uid 1000 (`node`), jinak server nepřečte `fcm.json` a padá. Push zatím neověřen na zařízení
- 2026-11-30 – Android: animace (přechody obrazovek, vkládání a mazání řádků, splnění úkolu, počty, spodní lišta), predictive back jako v systémovém nastavení (zmenšení do zaoblené karty s náhledem předchozí obrazovky), oprava přihlášení (AppCompat téma přijímače, bez `nonce`); tokeny pohybu v `ui/Motion.kt`. Ověřeno jen buildem, testy a lintem, pohyb na zařízení posuzuje majitel
- 2026-11-30 – Android: vzhled předělán podle návrhu (necommitnuto): tokeny z m3.css, světlé i tmavé schéma, domů s dlaždicemi, úkoly se skupinami a filtry, detail, nastavení, hledání, rychlé zadání; dynamické barvy ve výchozím stavu vypnuté. Ověřeno na emulátoru proti vykresleným deskám návrhu (Domů, Dnes, Detail, Nastavení, tmavý režim); testy a lint čisté, debug hook odstraněn
- 2026-11-30 – Android: první běh na emulátoru po `-wipe-data`: aplikace běží, proti mocku projde výměna kódu, sync, seznamy, ikony Tabler, detail. Opraveno: nečitelný text v tmavém režimu (chybějící Surface), zdvojený záhlaví (systémový ActionBar), nevzhledná ikona (nová adaptivní). Přidán záznam posledního pádu. Pád po PocketID nereprodukován (nešlo se přihlásit), čeká na stopu z telefonu
- 2026-11-29 – Android etapa 12 (necommitnuto): výběr ikony seznamu z celé sady Tabler (5 525 ikon z balíčku `@tabler/icons` 3.54.0, vykreslení z cest SVG, filtr podle názvu a štítků) a doplnění designového artefaktu (Nastavení s kalendářem a značkami, kalendář zařízení, výběr předběžné připomínky); `TablerIndex` s testem (core 60)
- 2026-11-29 – Android etapa 11 (necommitnuto): editor opakování v detailu úkolu (denně až ročně, interval, dny v týdnu, od splnění, konec datem nebo počtem) a předběžná připomínka; pravidlo staví `buildRule` s testem (core 58). Bez vizuální kontroly
- 2026-11-29 – Android etapa 10 (necommitnuto): nezávislý audit kódu bez zařízení a opravy 13 nálezů: nekonečná smyčka kalendáře, nezrušitelné opakování naléhavého alarmu, práce v čerstvě spuštěném procesu před načtením relace, odhlášení při 429 z refresh, alarmy a události po odhlášení, výjimky v kalendáři opakování, zásah akcí notifikace do termínu, hodiny HLC v budoucnosti, zaseknutý stav sync, dávkový zápis stránky, alarmy smazaného seznamu; +12 testů (core 57)
- 2026-11-29 – Android etapa 9 (necommitnuto): synchronizace na pozadí (WorkManager po 15 min) jako náhrada za FCM a správa značek (přejmenování, barva, smazání s Vrátit); worker bez testu a bez ověření na zařízení
- 2026-11-29 – Android etapa 8 (necommitnuto): úkoly v kalendáři zařízení (D-050), kalendář na seznam, úpravy z kalendáře zpět do úkolu, nová událost jako úkol, převod opakování (RRULE) s testy; poskytovatel kalendáře neověřen na zařízení
- 2026-11-29 – Android etapa 7 (necommitnuto): příprava vydání, podpisová konfigurace z prostředí, release build (APK a AAB) ověřen i s testovacím klíčem, workflow `android.yml` na tag `android-v*` (SHA piny, schválení v `release`, secrets s klíčem), `docs/ANDROID.md`. Tag nevytvořen, secrets a ruleset na `android-v*` musí doplnit majitel v UI
- 2026-11-29 – Android etapa 6 (necommitnuto): živý sync přes SSE na popředí (test s MockWebServer), obrazovka Hledat (bez diakritiky, poznámky, značky), Nastavení (dynamické barvy, čas celodenních připomínek se posílá i na server, účet, verze), úprava seznamu (název, barva), spodní lišta na telefonu a navigační rail na tabletu; 45 testů `core`, 5 `app`. Bez ověření na zařízení. Chybí ikona seznamu (celá sada Tabler), FCM a podepsané vydání
- 2026-11-29 – Android etapa 5 (necommitnuto): adaptivní layout podle šířky okna: telefon beze změny, od 600 dp sidebar a seznam nebo detail, od 840 dp sidebar, seznam a detail vedle sebe; navigace nahrazuje pohled a úkol místo skládání, přehledy a sdílení překrývají panely; 4 testy navigace. Bez vizuální kontroly (emulátor nešel použít), chybí navigační rail, protože Hledat a Nastavení ještě nejsou
- 2026-11-29 – Android etapa 4 (necommitnuto): chytré zadání (port `smart.ts`, 8 testů z webu), značky (v řádku, detail, pohled podle značky), přílohy (výběr souboru, nahrání po syncu i offline, stažení na vyžádání), koš s obnovou a starší vyřízené z archivu; 42 testů v `core`. Bez ověření na zařízení
- 2026-11-29 – Android etapa 3 (necommitnuto): sdílení seznamů (členové, pozvání hledáním uživatelů, odebrání), Opustit seznam s potvrzením, řešitel úkolu, podtitulek „Sdíleno s“ a avatar řešitele; API členů a test členství. Bez ověření na zařízení
- 2026-11-29 – Android etapa 2 (necommitnuto): lokální připomínky přes AlarmManager (přesné, floating time, předběžné), kanály, akce Splnit a Odložit, naléhavý alarm na celou obrazovku s opakováním po 2 min, přeplánování po změně dat, restartu a změně pásma, průvodce oprávněními a diagnostika; 7 testů plánovače. Bez FCM (chybí projekt Firebase) a bez ověření na zařízení
- 2026-11-29 – Android etapa 1 (rozpracováno, necommitnuto): `remio-android/` s `core` (HLC, UUIDv7, fractional index, merge, opakování, Room, sync push/pull, 30 testů) a `app` (přihlášení AppAuth, seznamy, úkoly, detail, koš s Vrátit). Sestaví se a testy projdou, na zařízení neověřeno (emulátor Android 17 nešel spustit aplikaci)
- 2026-11-29 – Android: rozhodnutí D-047 až D-049 (Room, Retrofit, Hilt, minSdk 31, Play + APK s vlastním klíčem, skill claude-android-ninja); design artefakt doplněn o 18 Android obrazovek, tablet a foldable, web a admin převedeny na ikony Tabler
- 2026-11-29 – Design artefakt dorovnán na web pro Android a iPad: menu úkolu a seznamu (dlouhé podržení), smazání s Vrátit bez potvrzení, výběr ikony s filtrem, starší vyřízené na vyžádání jen ke čtení, koš bez ručního vysypání, chip Všechny značky, ikony Tabler v 25 obrazovkách; 8 nových obrazovek
- 2026-11-29 – Release na ghcr.io (D-044, D-045): workflow na tag `v*` (testy, schválení v environmentu `release`, nativní build amd64 a arm64 a spojení do jednoho tagu), zabezpečení repa (omezené Actions, SHA piny, rulesety, secret scanning, Dependabot), override esbuildu, tagy `v0.1.0` a `v0.1.1`
- 2026-11-29 – Web nasazen na weby-de za NPM, přihlášení přes PocketID funguje: přepis podle designu, Tabler ikony a výběr ikon (D-046), pravý klik menu, animace a Vrátit místo potvrzování, průchod podle Apple principů, písmo i rozestupy v rem, favicona, archiv starších vyřízených (`GET /archive`), chytré zadání (D-043), panel sdílení; server 91 testů, web 50

### Důležité věci
- Rozsah v1 je velký (sdílení, přiřazování, widgety, share extension). Při plánování rozdělit na etapy.
- iOS má limit 64 lokálních notifikací, klient plánuje jen okno nejbližších (server push jako záloha).
- Repo `lufigo/remio` je veřejné a patří organizaci. Lokálně se testy a build pouští v dockeru, na GitHubu jen release workflow na tag `v*` (D-044). **Tag nikdy nevytvářej bez výslovného souhlasu majitele**, schválení buildu dělá majitel sám.
- Zabezpečení repa (D-045): Actions jen vybrané akce se SHA pinem, token `read`, rulesety na tagy `v*` a `main`, secret scanning, Dependabot (akce a Docker; major Node ručně, `node:26` nemá corepack). Nové akce přidávej připnuté na celý commit SHA. `pnpm-workspace.yaml` obsahuje override `esbuild@<0.25.0`.
- Nasazení: ssh `weby-de`, `/opt/remio`, server na `10.10.10.163:8092`, TLS řeší NPM na jiném stroji (`TRUST_PROXY=true`), veřejná adresa `https://remio.bitori.cz`, OIDC přes PocketID. Tajemství jen v `/opt/remio/.env` a `/opt/remio/secrets`, nikdy v repu.
- Ikony jsou jen z Tabler Icons (D-046), žádné emoji. Písmo a rozestupy jsou v `rem`. Smazání úkolu a seznamu jde do koše a ukáže hlášku Vrátit, bez potvrzení.
- Rizika: spolehlivost připomínek (iOS 64 slotů, tichý push, Android baterie), sync ve třech jazycích (sdílené testovací vektory), auto-založení účtů z PocketID a první přihlášený jako admin.
- Import z Apple Reminders zatím mimo plán (rozhodnout později). Ruční vysypání koše před 30 dny záměrně chybí (kolidovalo by s D-015).
- Design je v artefaktu [remio – návrh](https://claude.ai/artifact/G7u6CY93djfNkSDHm5bFKc) (stránky Android, Web a iPad, soubory v scratchpadu session, nejsou v repu) je dorovnaný na web v Androidu a iPadu (2026-11-29), webové a administrační obrazovky v něm mají ještě staré ikony. Chování pro nativní klienty je v `docs/DESIGN.md`. Soubor `design/index.html` je jen původní prototyp webu.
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
- D-037 – Plný resync nevzkřísí smazané záznamy
- D-038 – NLP, widgety, share extension a přílohy do v1.1 (web má NLP a přílohy už teď)
- D-039 – Požádat o Critical Alerts včas
- D-040 – iPad primární pro vzhled a rozložení, pořadí klientů dle D-019
- D-041 – Web: Svelte 5 + Vite + TypeScript
- D-042 – Smazání jde přes koš (skutečná obnova), konečné až po 30 dnech
- D-043 – Chytré zadání na webu, parser je vzor pro nativní klienty
- D-044 – Release image na ghcr.io jen na tag, nativní amd64 a arm64, po souhlasu
- D-045 – Zabezpečení repa a vydání
- D-046 – Ikony jen z Tabler Icons
- D-047 – Android: Room, Retrofit, Hilt, minSdk 31, adaptivní layout, `remio-android/`
- D-048 – Android: AppAuth přihlášení, přesné alarmy
- D-049 – Android: distribuce přes Google Play
- D-050 – Android: úkoly v kalendáři zařízení s úpravami zpět
- D-051 – Jeden release workflow: tag `v*` vydá vše, `server-v*` jen server, `android-v*` jen Android
- D-052 – Klienty pro Windows a Linux (záměr, technologie otevřená)
- D-053 – Android: skládací telefon, uvnitř dva panely, venku jako telefon

## Údržba dokumentace

Tento projekt používá skill `project-docs`. Během práce:

- Když s uživatelem **rozhodneme** něco, co ovlivní budoucí práci (technologie, architektura, datový model, rozsah, konvence), zapiš to hned do `docs/decisions.md` jako nové D-xxx a přidej odkaz do „Klíčová platná rozhodnutí“. Návrh, který uživatel nepotvrdil, není rozhodnutí.
- Když **dokončíme milník**, zapiš ho do „Poslední milníky“.
- Když narazíš na **riziko, bloker nebo dočasné řešení**, přidej ho do „Důležité věci“.
- Nový příkaz nebo konvenci zapiš do `AGENTS.md`, změnu architektury do `docs/DESIGN.md`.
- Na konci většího bloku práce (nebo když se uživatel loučí) nabídni `/project-docs sync`.
