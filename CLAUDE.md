# remio

@AGENTS.md

> Účel a rozsah: [docs/PROJECT.md](docs/PROJECT.md) · Architektura: [docs/DESIGN.md](docs/DESIGN.md) · Sync: [docs/SYNC.md](docs/SYNC.md) · Datový model: [docs/DATA-MODEL.md](docs/DATA-MODEL.md) · Server: [docs/SERVER.md](docs/SERVER.md) · Poznámky: [docs/NOTES.md](docs/NOTES.md) · Poznámky na Androidu: [docs/ANDROID-NOTES.md](docs/ANDROID-NOTES.md) · API: [api/openapi.yaml](api/openapi.yaml) · Rozhodnutí: [docs/decisions.md](docs/decisions.md) · Historie: [docs/history.md](docs/history.md)

## Stav projektu

**Aktualizováno:** 2026-12-09
**Fáze:** Server a web nasazené, Android klient funguje (včetně skládacího telefonu), zatím bez veřejného vydání
**Cíl fáze:** Ověřit Android na skutečných zařízeních, opravit nastavení vydání na GitHubu a vydat první verzi, pak Apple klienty. Naplánované jsou i poznámky na webu (D-054).

### Rozpracováno
- [ ] Android poznámky (D-064): kroky 2 až 5 a bezpečnostní opravy v `main`, lokálně, nepushnuto. Offline cache hotová (strom a otevřené poznámky v Roomu, viz `docs/ANDROID.md`), ale neověřená na zařízení ani emulátoru (včetně migrace Room 1 na 2). Zbývá zapínání značek, ukotvené komentáře, vzdálené kurzory; neověřeno nahrání obrázku a souboru, import a export, tmavý režim, skládací rozložení, Backspace na softwarové klávesnici. Krok „nativní knihovna před podpisem“ ve `release.yml` zatím nikdy neběžel.
- [ ] Poznámky, etapa 2 (sdílení, veřejné odkazy, D-061): kroky 1 až 7 hotové na větvi `notes-spike`; před vydáním spustit `security-audit` nad veřejnými odkazy. Etapa 3 (vlastnosti v hlavičce, historie, odkazy a zpětné odkazy, komentáře, šablony, úkol z textu, Markdown, vložení webu): implementace hotová a nasazená z větve `notes-spike` (PR č. 9) (vlastnosti, historie, odkazy a zmínky, komentáře, šablony, úkol z textu, Markdown, vložení webu; výsledek v `docs/NOTES.md`), zbývá security-audit a zkouška ve dvou prohlížečích.
- [ ] Poznámky, etapa 1 (`docs/NOTES.md`): kroky 1 (zkouška), 2 (server: strom), 3 (server: obsah) 4 (web: kostra, přepínač modulů, strom, menu, přetahování, koš) 5 (editor: slash menu, bloky, emoji) 6 (soubory, obrázky) a 7 (hledání, export, úklid po 30 dnech, OpenAPI) hotové, tedy etapa 1 je kompletní na větvi `notes-spike`, zatím necommitnuto; zkušební trasa `#/notes-spike/` zmizela, editor je zatím jen holý text se sdílenými kurzory (krok 5). Pořadí vůči Apple klientům ?
- [ ] Oprava odhlašování při dvou oknech webu je v `main` (`7436581`), na server zatím nenasazená.
- [ ] GitHub, jen v UI (zjištěno 2026-12-07): ruleset `Release tags` má `v-*` místo `v*`, takže tagy `vX.Y.Z` nejsou chráněné; v environmentu `release` je `v*` zapsané jako větev, ne jako tag, takže vydání tagem `v…` neprojde.
- [ ] Ověření na zařízení: push FCM, připomínky a naléhavý alarm, kalendář, skládací rozložení na Z Fold (tmavý režim, plynulost).
- [ ] Ověření serveru naostro: push APNs a FCM, zkušební obnova ze zálohy, „Zkušební prohlídka webu“ v `docs/OPERATIONS.md`, SSE přes NPM.
- [ ] Organizace `lufigo` (jen UI): 2FA, rozpočet 0 $ pro Actions a Packages, seznam povolených akcí (GitHub a `docker/*`).

### Další kroky
1. První vydání z `release.yml` (D-051, ještě nikdy neběžel). Tag jen po výslovném souhlasu majitele.
2. Na weby-de přejít z buildu ze zdrojáků na `docker compose pull && up -d` z ghcr.io (D-044), pokud se tak ještě nestalo (?).
3. Dependabot upozornění č. 2 (`minimatch`, nízká závažnost).
4. Apple klienty (iPad, iPhone, Mac; D-019, D-040), předtím rozhodnout lokální DB a knihovny HLC, UUIDv7 a fractional index pro Swift. Později Windows a Linux (D-052).
5. Rozhodnout otevřené: politika přijímání nových uživatelů, výchozí seznam při rychlém zadání, server push pro floating time, rotace podpisového klíče tokenů.
6. Volitelně web: gesta na mobilu, testy komponent nebo e2e, PNG ikona pro iOS, novější Node (`node:26` nemá corepack).

### Poslední milníky
- 2026-12-09 – Android: poznámky, kroky 2 až 5 (strom, vlastnosti, soubory, přítomnost, historie, komentáře, sdílení, hledání, export a import), ověřeno na emulátoru proti serveru, bez offline cache (D-064)
- 2026-12-09 – Poznámky: správa vlastností v nastavení se sidebarem, rozsah globální nebo kolekce, barevné hodnoty, výchozí hodnoty (D-063)
- 2026-12-09 – Poznámky, etapa 3: vlastnosti v hlavičce, historie, odkazy a zmínky, komentáře, šablony, úkol z textu, Markdown, vložení webu (D-062)
- 2026-12-01 – Jeden release workflow s tagy `v*`, `server-v*`, `android-v*` (D-051), klienty pro Windows a Linux v plánu (D-052), README

### Důležité věci
- Android offline poznámky: strom a trash jsou v tabulce `meta` (klíče `notes.*`), stav Yjs každé otevřené poznámky v `note_docs` (limit 200, mažou se nejdéle neotevřené bez neodeslaných změn). Vytvoření, přesun a smazání uzlů i změna titulku zůstávají jen online. Odhlášení smaže i neodeslané offline změny poznámek.
- Android poznámky: server odmítne přístupový token s platností delší než asi 24 dní (přetečení časovače, WebSocket se hned zavře). Id z textu poznámky se do cest požadavků pouští jen v tvaru bez `..` (`NotesApi`, `bad_id`). Rust se pinuje v `remio-android/yrs-bridge/rust-toolchain.toml`, build běží s `--locked`. Pád FCM registrace bez Play služeb (`Push.kt:31`) je starý a nesouvisí s poznámkami.
- Poznámky: `sweepOrphans` by jejich soubory po dni smazal, WebSocket potřebuje kontrolu `Origin` a v NPM zapnuté Websockets Support (detaily v `docs/NOTES.md`).
- Repo `lufigo/remio` je veřejné a patří organizaci. Testy a build serveru se lokálně pouští v dockeru, na GitHubu běží jen release workflow. **Tag nikdy nevytvářej bez výslovného souhlasu majitele**, schválení buildu dělá majitel sám.
- Zabezpečení repa (D-045): Actions jen vybrané akce se SHA pinem, token `read`, rulesety na tagy a `main`, secret scanning, Dependabot. `pnpm-workspace.yaml` obsahuje override `esbuild@<0.25.0`.
- Nasazení: ssh `weby-de`, `/opt/remio`, `https://remio.bitori.cz` za NPM (`TRUST_PROXY=true`), OIDC přes PocketID. Tajemství jen v `/opt/remio/.env` a `/opt/remio/secrets`; složka `secrets` musí patřit uid 1000, jinak server padá.
- `google-services.json` a podpisový keystore nikdy v repu ani v chatu.
- Ikony jen z Tabler Icons (D-046), žádné emoji. Smazání úkolu a seznamu jde do koše s hláškou Vrátit, bez potvrzení.
- Rizika: spolehlivost připomínek (iOS 64 slotů, tichý push, Android baterie), sync ve třech jazycích (sdílené testovací vektory), auto-založení účtů z PocketID a první přihlášený jako admin.
- iOS má limit 64 lokálních notifikací, klient plánuje jen okno nejbližších.
- Import z Apple Reminders zatím mimo plán. Ruční vysypání koše před 30 dny záměrně chybí (D-015).
- Design: artefakt [remio – návrh](https://claude.ai/artifact/G7u6CY93djfNkSDHm5bFKc) (Android, Web, iPad), není v repu. Zbývá iPhone varianta Apple. Chování pro nativní klienty je v `docs/DESIGN.md`.
- Nepotvrzené návrhy v SERVER.md: access token 15 min a otáčený refresh token, členové do seznamu bez potvrzení, web přes cookie.
- Místní účty a registrace přijdou později, tlačítko v administraci je vypnuté se štítkem Brzy.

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
- D-054 až D-063 – Poznámky (suite, spolupráce, sdílení, obsah, úkoly z textu, etapy, technický základ, pravidla sdílení, vlastnosti, etapa 3 a správa vlastností), viz [docs/NOTES.md](docs/NOTES.md)
- D-064 – Android: poznámky s nativním Yjs (Yrs přes UniFFI) a editorem v Compose, offline cache

## Údržba dokumentace

Tento projekt používá skill `project-docs`. Během práce:

- Když s uživatelem **rozhodneme** něco, co ovlivní budoucí práci (technologie, architektura, datový model, rozsah, konvence), zapiš to hned do `docs/decisions.md` jako nové D-xxx a přidej odkaz do „Klíčová platná rozhodnutí“. Návrh, který uživatel nepotvrdil, není rozhodnutí.
- Když **dokončíme milník**, zapiš ho do „Poslední milníky“.
- Když narazíš na **riziko, bloker nebo dočasné řešení**, přidej ho do „Důležité věci“.
- Nový příkaz nebo konvenci zapiš do `AGENTS.md`, změnu architektury do `docs/DESIGN.md`.
- Na konci většího bloku práce (nebo když se uživatel loučí) nabídni `/project-docs sync`.
