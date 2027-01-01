# remio

@AGENTS.md

> Účel a rozsah: [docs/PROJECT.md](docs/PROJECT.md) · Architektura: [docs/DESIGN.md](docs/DESIGN.md) · Sync: [docs/SYNC.md](docs/SYNC.md) · Datový model: [docs/DATA-MODEL.md](docs/DATA-MODEL.md) · Server: [docs/SERVER.md](docs/SERVER.md) · Poznámky: [docs/NOTES.md](docs/NOTES.md) · Poznámky na Androidu: [docs/ANDROID-NOTES.md](docs/ANDROID-NOTES.md) · Kalendář: [docs/CALENDAR.md](docs/CALENDAR.md) · Apple: [docs/APPLE.md](docs/APPLE.md) · App Store: [docs/APP-STORE.md](docs/APP-STORE.md) · Google Play: [docs/GOOGLE-PLAY.md](docs/GOOGLE-PLAY.md) · API: [api/openapi.yaml](api/openapi.yaml) · Rozhodnutí: [docs/decisions.md](docs/decisions.md) · Historie: [docs/history.md](docs/history.md)

## Stav projektu

**Aktualizováno:** 2026-12-30
**Fáze:** Server, web, Android a Apple klient (iPhone, iPad, Mac) hotové; vydané verze 1.1.0 serveru, Androidu a Macu z GitHubu, iOS prošel review v App Store, Mac verze v App Store čeká na nové odeslání
**Cíl fáze:** Dostat Mac aplikaci do App Store a ověřit verzi 1.1.0 na zařízeních a serveru naostro.

### Rozpracováno
- [ ] Kalendář (D-089 až D-103): funkce a etapy dohodnuté 2026-12-19, plán v `docs/CALENDAR.md`. Návrh obrazovek etapy 1 je v artefaktu na stránce Kalendář (46 obrazovek), prošel kontrolou podle HIG (Apple) a kontrolou detailů (web, Android), pravidla v D-103. Na větvi `calendar` hotové `cal-core`, server, web (kroky 1 a 2), Android a Apple (kroky 1 a 2) a bezpečnostní audit s opravami. Etapa 2 začala: server má odběr kalendáře z adresy (migrace 0022), svátky (D-104, migrace 0023) účastníky z remia s odpovědí (D-091, migrace 0024) a CalDAV klienta (D-093, migrace 0025, ověřeno proti Radicale). Klienty etapy 2: web (odběry, svátky, účastníci, CalDAV, administrace), Android a Apple (totéž bez administrace) napsané. Etapa 2 ověřená na emulátoru a v simulátoru. Etapa 3 začala CalDAV serverem (D-105, migrace 0026) se správou hesel pro aplikace na webu, Androidu a Apple a s profilem pro Apple zařízení (D-106, migrace 0027). `security-audit` plochy `/dav/` s opravami hotový. Pozvánky e-mailem (D-107, migrace 0028) napsané na serveru, webu, Androidu a Apple. Volný čas a rezervační stránky (D-108, migrace 0030): návrh v artefaktu (stránka Rezervace), server, web, Android a Apple hotové. `security-audit` stránek `/b/` a `/bm/` s opravami hotový (migrace 0031). Další krok: ověření CalDAV serveru s Apple Kalendářem, Thunderbirdem a DAVx⁵ a doručení pozvánek skutečným SMTP.
- [ ] Vydání Apple klienta v App Store (`docs/APP-STORE.md`): iOS prošel review. Mac verzi 1.0 Apple zamítl (2.3.10, zmínky o Androidu); texty bez Androidu, screenshoty v původní grafice a verze 1.1 (build 2) jsou připravené, zbývá v App Store Connect přepsat číslo verze na 1.1, nahrát build a odeslat. Neověřeno na zařízení: push z ostrého serveru, tichý push a akce Hotovo a Odložit, AlarmKit, OIDC a registrace v aplikaci, tažení prstem a zkratky naživo; u poznámek psaní offline, živá změna při psaní, vložení souboru z Files a vlastní kurzor viděný na webu, iPad na výšku s panelem Informace. Seznam v `docs/APPLE.md` (Do vydání).
- [ ] Mac aplikace (D-081, D-082): `mac-v1.1.0` vydaný z GitHubu (DMG se Sparkle), appcast v obou feedech. Zbývá ověřit aktualizaci z 1.0.0 a z beta verze a u poznámek přílohy, komentáře, sdílení, hledání, export a import; doplnit patičku s počtem slov, Historii ⌥⌘Y a Kopírovat odkaz.
- [ ] Android UnifiedPush (D-086, verze 0.1.20): napsané, `core` testy a debug build prochází, aplikace na emulátoru startuje, v `main` (86a446a). Zbývá ověřit s ntfy na zařízení (registrace, okamžitý sync, přiřazení, přepnutí FCM ↔ UnifiedPush) a přihlášení po upgradu ze 0.1.19 (Tink zvednutý na 1.24.0 kvůli connectoru). Server s D-086 je nasazený. Detaily v `docs/ANDROID.md`.
- [ ] Android poznámky (D-064): kroky 2 až 5 a bezpečnostní opravy v `main`, offline cache ve verzi 0.1.14. Offline cache hotová (strom a otevřené poznámky v Roomu, viz `docs/ANDROID.md`), ale neověřená na zařízení ani emulátoru (včetně migrace Room 1 na 2). Zbývá zapínání značek, ukotvené komentáře, vzdálené kurzory; neověřeno nahrání obrázku a souboru, import a export, tmavý režim, skládací rozložení, Backspace na softwarové klávesnici.
- [ ] Poznámky na webu a serveru (etapy 1 až 3) jsou v `main`: zbývá `security-audit` nových ploch etapy 3 a zkouška ve dvou prohlížečích (stav v `docs/NOTES.md`).
- [ ] Vydání 1.1.1: server nasazený na weby-de, tag `v1.1.1` vystavený, build doběhl 2026-12-30, GitHub Release je zatím koncept a chybí v něm poznámky k vydání. Android a Mac 1.1.1 majitel 2026-12-30 zastavil: verze jsou zvednuté v `main`, tagy neexistují a bez nového pokynu nevznikají. iOS 1.1.1 (build 3) nahrává majitel sám.
- [ ] Nastavení v kategoriích (D-121): Android i Apple napsané podle schváleného návrhu a ověřené v emulátoru, simulátoru a na Macu proti serveru v dockeru, v `main` (nevydané). Zbývá zkouška na zařízeních, instalace profilu a s vydáním aplikací upravit `docs-pages` (cesty v `tasks/trash.md`, `tasks/calendar.md`, `notes/properties.md`, `apps/connect.md`, `calendar/other-apps.md`).
- [ ] Mac: import Markdownu (D-122): v `main` v `remio` (server) a `remio-apple`, vychází ve verzi 1.1.2. Vyzkoušené v aplikaci proti serveru v dockeru se simulovaným přetažením. Zbývá tažení myší z Finderu, nová složka z listu, panel z nabídky, import z Nastavení a ze samostatného okna (seznam v `docs/APPLE.md`). Server musí vyjít a být nasazený dřív než Mac, jinak chybí Nahradit a Vrátit. Artefakt je na limitu 512 souborů, před další deskou je potřeba nějakou smazat.
- [ ] Ověření na zařízení: push FCM, připomínky a naléhavý alarm, kalendář, skládací rozložení na Z Fold (tmavý režim, plynulost).
- [ ] Ověření serveru naostro: push APNs a FCM, zkušební obnova ze zálohy, „Zkušební prohlídka webu“ v `docs/OPERATIONS.md`, SSE přes NPM.
- [ ] GitHub Pages (jen UI): Settings › Pages › Source GitHub Actions, pak spustit `pages` ručně. Volitelně proměnné `GOATCOUNTER`, `PLAY_URL`, `APPSTORE_URL`, `MAC_URL` (D-085).
- [ ] Organizace `lufigo` (jen UI): 2FA, rozpočet 0 $ pro Actions a Packages, seznam povolených akcí (GitHub a `docker/*`).

- [ ] Windows klient (`lufigo/remio-win`, D-115 až D-117): návrh hotový, implementace nezačala; otevřené body v `docs/WINDOWS.md` toho repa (klávesa Win+Alt+R, knihovny pro lokální DB a sync, jádra v Rustu z .NET, podpisový certifikát a aktualizace).

### Další kroky
1. Kalendář podle `docs/CALENDAR.md`: `cal-core` v Rustu (UniFFI a WASM, D-098), server (entity v syncu, ICS, sdílení), pak web, Android a Apple současně (D-089). Windows je ve fázi návrhu (viz Rozpracováno), Linux později (D-052).
2. Na weby-de přejít z buildu ze zdrojáků na vydaný image 1.1.1, až vyjde (`docker compose pull && docker compose up -d`, D-044), napřed záloha.
3. Dependabot upozornění č. 2 (`minimatch`, nízká závažnost).
4. Rozhodnout otevřené: výchozí seznam při rychlém zadání, server push pro floating time, rotace podpisového klíče tokenů.
5. Volitelně web: gesta na mobilu, testy komponent nebo e2e, PNG ikona pro iOS, novější Node (`node:26` nemá corepack).

### Poslední milníky
- 2026-12-27 – Mac 1.1.0 vydaný z GitHubu (`mac-v1.1.0` v `remio-apple`), appcast i ve starém feedu pro 1.0.0; vydaný je i server a Android 1.1.0
- 2026-12-27 – App Store: iOS prošel review, pro zamítnutou Mac verzi připravené texty, screenshoty a build 1.1; `PRIVACY.md` doplněná o push relay a Device ID v privacy manifestu
- 2026-12-23 – Android: tažitelný panel podrobností (D-118), klepnutí v měsíci zakládá událost, opravené animace přepínání na telefonu; tag `v1.1.0-beta.5` vystavený, build a zkouška na Foldu teprve proběhnou
- 2026-12-23 – Prémiové přihlášení na iOS, Macu a Androidu a zbytek Mac aplikace (nastavení, lišta, rychlé zadání, alarm) podle desek, na Androidu přepínání modulů bez animace a adresa serveru jako samostatný krok; sloučeno do `main` (`remio-apple` 609579b, `remio-android` d22f448), ověřeno v simulátoru a emulátoru, iPad na šířku a tlačítko OIDC na telefonech neověřené
- 2026-12-23 – Windows: návrh aplikace (43 obrazovek, styl schválený) a repo `lufigo/remio-win` (D-115 až D-117), kód zatím žádný

### Důležité věci
- Mac 1.0.0 čte starý feed `lufigo/remio/releases/download/mac-appcast/appcast.xml`, novější verze feed v `lufigo/remio-apple`. `mac-feed.yml` starý feed neplní: po každém finálním vydání Macu tam nahrát appcast ručně (`gh release upload mac-appcast -R lufigo/remio appcast.xml --clobber`), dokud mohou existovat instalace 1.0.0.
- Podklady pro App Store (texty, screenshoty, generátor `Tools/screenshots.py`, `docs/APP-STORE.md`) majitel nechce commitovat: leží necommitnuté v `remio-apple` a `remio`. Jejich dřívější verze je ve `stash@{0}` v `remio` („App Store changes“), nemazat. V popisu ani na screenshotech nesmí být cizí platformy.
- Demo účet pro App Review je `review@remio.bitori.cz` (kalendář doplněný 2026-12-27 přes importní kód na serveru). Úkoly mají termíny do 2026-12-28, před dalším odesláním je posunout.
- Android a `cal-core`: po změně `cal-core` dal inkrementální build jednou do APK starou `libcal_core.so` (pád `UnsatisfiedLinkError` při otevření kalendáře), přestože `core/build/calcore/jniLibs` byla nová. Po změně `cal-core` ověř symboly v APK nebo stav s `--rerun-tasks`. Chybějící kalendář svátků na emulátoru byla chyba syncu na serveru: `pull` četl každou entitu z jiného snímku, takže zápis uprostřed pullu posunul kurzor za záznamy, které klient nedostal. Opraveno (`repeatable read`, `server/test/sync-snapshot.test.ts`), na weby-de nasazeno 2026-12-24. Klientovi, který už o záznamy přišel, pomůže jen nové přihlášení.
- Google Play: zásady ochrany soukromí aplikací jsou zveřejněné v `PRIVACY.md` na GitHubu (při přidání smazání účtu do klientů upravit odstavec o smazání). Před odesláním chybí smazání účtu v Android aplikaci i webový odkaz (povinné u aplikací s registrací), anglický návod k instalaci serveru a schválení `USE_FULL_SCREEN_INTENT` (detaily v `docs/GOOGLE-PLAY.md`). Ikona v obchodě se generuje z `design/store/`.
- Android offline poznámky: strom a trash jsou v tabulce `meta` (klíče `notes.*`), stav Yjs každé otevřené poznámky v `note_docs` (limit 200, mažou se nejdéle neotevřené bez neodeslaných změn). Vytvoření, přesun a smazání uzlů i změna titulku zůstávají jen online. Odhlášení smaže i neodeslané offline změny poznámek.
- Android poznámky: server odmítne přístupový token s platností delší než asi 24 dní (přetečení časovače, WebSocket se hned zavře). Id z textu poznámky se do cest požadavků pouští jen v tvaru bez `..` (`NotesApi`, `bad_id`). Rust se pinuje v `yrs-bridge/rust-toolchain.toml` (most je od D-076 v kořeni repa), build běží s `--locked`.
- Kalendář, účastníci: pozvanému chodí v pullu události z kalendářů, jejichž není členem (s cizím `calendar_id`). Klienty to musí umět dřív, než server s migrací 0024 půjde na weby-de; hledání a osobní ICS odkaz pozvané události zatím nezahrnují.
- Poznámky: `sweepOrphans` by jejich soubory po dni smazal, WebSocket potřebuje kontrolu `Origin` a v NPM zapnuté Websockets Support (detaily v `docs/NOTES.md`).
- Repo `lufigo/remio` je veřejné a patří organizaci. Testy a build serveru se lokálně pouští v dockeru, na GitHubu běží jen release workflow. **Tag nikdy nevytvářej bez výslovného souhlasu majitele**, schválení buildu dělá majitel sám.
- Zabezpečení repa (D-045): Actions jen vybrané akce se SHA pinem, token `read`, rulesety na tagy a `main`, secret scanning, Dependabot. `pnpm-workspace.yaml` obsahuje override `esbuild@<0.25.0`.
- Na weby-de je od 2026-12-21 `TRUST_PROXY=10.10.10.23` (adresa NPM, ověřeno podvrženou hlavičkou); když se adresa NPM změní, všichni začnou sdílet jednu adresu a je potřeba ji upravit. Číselná hodnota (`1`, `2`) ve Fastify 5.12.8 nevěří žádné proxy, i když ji `.env.example` a `docs-pages` doporučují. Záloha `.env` před změnou je v `/opt/remio/backups/env-before-trust-proxy`.
- Na weby-de běží image postavený na serveru ze zdrojáků `main` 8f20e73 (nasazeno 2026-12-30, migrace 0032, záloha `backups/db-20261230T110600Z.dump`, předchozí image `remio-rollback:pre-1.1.1`; klíč kalendáře v `secrets/calendar.key`, D-100) pod jménem `ghcr.io/lufigo/remio:latest`. Vydaný image 1.1.0 je starší, takže `docker compose pull` spusť až po vydání 1.1.1. Zdrojáky se nahrávají přes `git archive HEAD | ssh weby-de 'tar -x --no-same-owner -C /opt/remio'` a submodul `git -C remio-core archive --prefix=remio-core/ HEAD | ssh weby-de 'tar -x --no-same-owner -C /opt/remio'`, pak záloha, `docker compose build server` a `docker compose up -d --force-recreate server` (samotné `up -d --build` kontejner jednou nepřestavělo, ověř čas startu). Staré složky `cal-core`, `yrs-bridge` a klientů v `/opt/remio` jsou nepoužité.
- Nasazení: ssh `weby-de`, `/opt/remio`, `https://remio.bitori.cz` za NPM (`TRUST_PROXY`, viz výše), OIDC přes PocketID. Tajemství jen v `/opt/remio/.env` a `/opt/remio/secrets`; složka `secrets` musí patřit uid 1000, jinak server padá.
- `google-services.json` a podpisový keystore nikdy v repu ani v chatu.
- Ikony jen z Tabler Icons (D-046), prezentační web `site/` z Phosphor (D-120), žádné emoji. Smazání úkolu a seznamu jde do koše s hláškou Vrátit, bez potvrzení.
- Kalendář: `cal-core` běží na serveru synchronně v hlavním vlákně Node; limity v jádře (viz `docs/CALENDAR.md`, Soukromí a limity) drží jeden .ics kolem 200 ms, worker s časovým limitem zatím chybí.
- Rizika: spolehlivost připomínek (iOS 64 slotů, tichý push, Android baterie), sync ve třech jazycích (sdílené testovací vektory), auto-založení účtů z PocketID a první přihlášený jako admin.
- iOS má limit 64 lokálních notifikací, klient plánuje jen okno nejbližších. Apple build pro zařízení potřebuje tým s capability Push Notifications a Time Sensitive Notifications (`apple/Config/Remio.entitlements`). Server na weby-de posílá přes produkční APNs (`APNS_SANDBOX=false`), takže push dojde jen buildům z TestFlightu a App Storu, ne buildu spuštěnému z Xcode.
- Notifikace v aplikacích z App Store a Google Play fungují u vlastního serveru jen přes push relay (`PUSH_RELAY_TOKEN`), na Androidu také přes UnifiedPush (ntfy).
- Apple v App Store: smazání účtu v aplikaci je podmínka review (D-069); server `DELETE /me` je nasazený na weby-de, Android (Účet → Smazat účet) i Apple (Účet → Smazat účet) ho volají, web také (Nastavení → Účet). App Review se přihlašuje demo účtem na ostré instanci (D-068). Apple buildy jdou ručně z Xcode, `release.yml` je nevydává.
- Import z Apple Reminders zatím mimo plán. Ruční vysypání koše před 30 dny záměrně chybí (D-015).
- Design: artefakt [remio – návrh](https://claude.ai/artifact/G7u6CY93djfNkSDHm5bFKc) (Android, Web, iPad, iPhone), není v repu; export v `design/artifact/` je starý. Chování pro nativní klienty je v `docs/DESIGN.md`.
- Nepotvrzené návrhy v SERVER.md: access token 15 min a otáčený refresh token, členové do seznamu bez potvrzení, web přes cookie.
- Místní účty (D-075): migrace 0017 mění `users` (identita OIDC je vydavatel a `sub`, starým účtům doplní vydavatele start serveru z `OIDC_ISSUER`, proto při nasazení nesmí `OIDC_ISSUER` chybět ani se změnit). Chybné přihlášení nesmí odlišit neznámý e-mail od špatného hesla. Místní účty jde vypnout jen tak, aby se admin nezamkl. OIDC účtům jméno přepisuje poskytovatel při každém přihlášení, web jim jméno měnit nedá. OIDC e-mail se ukládá jen s `email_verified: true`; pokud ho PocketID neposílá, OIDC účty zůstanou bez e-mailu.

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
- D-051 – (nahrazeno D-110) Jeden release workflow: tag `v*` vydá vše, `server-v*` jen server, `android-v*` jen Android
- D-052 – Klienty pro Windows a Linux (záměr, technologie otevřená)
- D-053 – Android: skládací telefon, uvnitř dva panely, venku jako telefon
- D-054 až D-063 – Poznámky (suite, spolupráce, sdílení, obsah, úkoly z textu, etapy, technický základ, pravidla sdílení, vlastnosti, etapa 3 a správa vlastností), viz [docs/NOTES.md](docs/NOTES.md)
- D-064 – Android: poznámky s nativním Yjs (Yrs přes UniFFI) a editorem v Compose, offline cache
- D-066 – Apple: jeden multiplatformní projekt v `apple/`, iOS 18, macOS 15 později, `RemioCore`, GRDB jako jediná závislost
- D-067 – Apple: SF Symbols v rozhraní, Tabler u ikon seznamů
- D-068 – Apple: App Store, upload ručně z Xcode, `/privacy` a `/support` na serveru (předvyplnění zrušeno D-074)
- D-069 – Smazání účtu v aplikaci (`DELETE /me`, sdílené přejde na člena)
- D-070 – Naléhavé na Apple: AlarmKit na 26+, jinak 5 opakování po 2 minutách (nahrazuje D-039)
- D-071 – Apple etapa 1: úkoly, sdílení, iPad klávesnice a drag & drop, přístupnost; poznámky v etapě 2
- D-073 – Pořadí: místní účty, Apple klient, App Store; chytré zadání a přílohy ve v1
- D-074 – Universal Purchase, bez předvyplněného serveru a bez služby (placení nahradilo D-078, službu push relay zavádí D-084)
- D-075 – Místní účty v remiu (e-mail a heslo, OIDC jen tlačítkem, registrace přepínačem, pozvánky, místní účty vypnutelné), volitelný obecný OIDC a SMTP
- D-065 – Apple: poznámky jako Apple Notes, přepínač klikem na remio, bez kreslení
- D-076 – Apple poznámky: editor v jednom UITextView, sdílený most `yrs-bridge` v kořeni, náhled ve stromu
- D-080 – Apple poznámky: první řádek podle stylu, nová poznámka začíná Nadpisem 1
- D-081 – Mac: Mac App Store ručně z Xcode a DMG s Developer ID, notarizací a Sparkle z `release.yml` jen na tag `mac-vX.Y.Z`
- D-082 – Mac: úkoly i poznámky, vydání spolu s iOS, návrh podle HIG v artefaktu napřed, sdílené jádro editoru, víc oken, chování po zavření a ikona v liště v nastavení, globální zkratka, okno alarmu
- D-083 – Mac: klávesy stylů poznámek jako Apple Notes (⇧⌘T, ⇧⌘H, ⇧⌘J, ⇧⌘B, ⇧⌘M, ⌘')
- D-084 – Push pro self-hosted instance přes relay, vlastní klíče per platforma, UnifiedPush na Androidu
- D-085 – Prezentační web v `site/` na GitHub Pages (`lufigo.github.io/remio`), verze a odkazy doplní build
- D-086 – UnifiedPush na Androidu: automaticky bez Play služeb, Web Push šifrování a VAPID z DB, jen veřejné https endpointy
- D-087 – První verze v App Store s poznámkami a Macem, App Privacy jen Device ID (push relay), marketing na prezentační web
- D-088 – Mac z GitHubu: cíl `Remio-DMG` se Sparkle, appcast v pohyblivém vydání `mac-appcast`, vydání `mac-vX.Y.Z` hned veřejné
- D-089 – Kalendář jako třetí modul, tři etapy na všech klientech současně
- D-090 – Kalendář: událost oddělená od úkolu, místní čas + IANA pásmo, RRULE, výjimky jako řádky, původní VEVENT
- D-091 – Kalendář: role Obsazeno/Čte/Upravuje, soukromé události, účastníci z remia
- D-092 – Kalendář: osobní připomínky, výchozí za kalendář, volitelně naléhavé
- D-093 – Kalendář: ICS export a import, odběr ICS serverem, CalDAV klient s LWW, později CalDAV server
- D-094 – Kalendář: pohledy, úkoly jako vrstva, tažení, zkratky jako Apple Kalendář
- D-095 – Kalendář: upozornění na změny, koš u sérií, převod úkol a událost, skrytá pásma, hledání napříč moduly, offline CalDAV
- D-096 – Kalendář: smazání účtu jako u seznamů, výchozí „Osobní“, vypínače a limity pro admina
- D-097 – Kalendář etapa 3: volný čas opt-in, plná rezervační stránka, iMIP s odkazy
- D-098 – Kalendář: sdílené jádro `cal-core` v Rustu (UniFFI a WASM), nové entity v existujícím syncu, `modules` v pullu
- D-099 – Kalendář: Mac jako Apple Kalendář, Android Material 3 se dvěma panely na Foldu, web s tiskem
- D-100 – Kalendář: údaje CalDAV šifrované klíčem v `secrets`, ICS token jen jako hash, testy v Rustu, korpus .ics, Radicale a Nextcloud
- D-101 – Kalendář: výjimky dědí nepřepsaná pole, „tato a další“ rozdělí klient, obecná tabulka `links`, přístupnost, lokalizace z regionu, úkoly mimo obsazenost
- D-102 – Kalendář: pohyb ze stávajících tokenů, klávesnice a sync bez animace, týden gestem s pružinou, tažení se zvednutím a dosednutím, omezený pohyb jen průhlednost
- D-103 – Kalendář: pravidla rozhraní z kontrol návrhu (bez rozlišení jen barvou, výměna odkazu s potvrzením, série s výchozí „Jen tato“, SF Symbols a 44 pt na Apple, navigace a predictive back na Androidu)
- D-104 – Kalendář: svátky z vestavěného generátoru v `cal-core` (CZ, SK, PL, DE, AT, GB, US), kalendář `holidays` jen ke čtení
- D-105 – Kalendář etapa 3: remio jako CalDAV server, hesla pro aplikace, události i úkoly
- D-106 – Kalendář: profil pro Apple zařízení přes jednorázový odkaz, heslo vznikne až při stažení
- D-107 – Kalendář: pozvánky e-mailem (iMIP) pro kohokoli, aktualizace při změně času a místa, odpověď na stránce remia, limity a vypínač
- D-108 – Kalendář: volný čas a rezervační stránky (samostatná tabulka rezervací, náhodný vyměnitelný odkaz, Najít čas jen u sdílejících, návrh napřed)
- D-110 – Rozdělení repa: `remio` (server, web, dokumentace), `remio-core` (Rust jádra a vektory jako submodule), `remio-apple`, `remio-android`, každé s vlastním vydáním
- D-109 – Betaverze tagem `-beta.N` (předběžné vydání, image bez `latest`, čísla buildu XXYYZZNN, Mac v kanálu Sparkle `beta` s přepínačem v Nastavení)
- D-111 – Globální hledání podle 12 detailů z videa (skupiny, nedávná, žádné slepé uličky, Esc maže a pak zavře), web hotový, klienti později
- D-112 – Hledání v klientech: skupiny a rozsahy jako web, na iPhonu a iPadu jedno hledání místo polí v modulech, na Macu ⌘F zůstává místní filtr
- D-113 – Apple kalendář: tažení jako na webu (myš hned, prst po podržení), na Macu běžná výška řádků, 44 pt jen na dotyku
- D-114 – Administrace: karta Upozornění na přehledu (kanály, relay, zařízení, denní počty v `push_daily`, Ověřit teď)
- D-117 – Windows klient má vlastní repo `lufigo/remio-win` (tam i D-115 a D-116)
- D-118 – Android: tažitelný panel podrobností, bez výběru obsah přes celou šířku; v měsíci klepnutí do dne zakládá událost
- D-119 – Android: kalendáře remia v kalendáři telefonu, obousměrně, výběr po jednom; Apple zůstává u CalDAV profilu
- D-120 – Prezentační web (`site/`) používá Phosphor Icons, ne Tabler
- D-121 – Nastavení aplikací v kategoriích, CalDAV a profil v Synchronizaci
- D-122 – Mac: import Markdownu přetažením a hromadně, list s cílem a metadaty
- D-077 – Licence AGPL-3.0 s výjimkou pro Firebase, Google Play services a Apple
- D-078 – Aplikace zdarma v obou obchodech, bez vlastních podmínek použití, vydavatel BMSL KV, s.r.o.
- D-079 – Android: ID aplikace `cz.remio.app` (stejné jako Apple), redirect `cz.remio.app:/oauth`

## Údržba dokumentace

Tento projekt používá skill `project-docs`. Během práce:

- Když s uživatelem **rozhodneme** něco, co ovlivní budoucí práci (technologie, architektura, datový model, rozsah, konvence), zapiš to hned do `docs/decisions.md` jako nové D-xxx a přidej odkaz do „Klíčová platná rozhodnutí“. Návrh, který uživatel nepotvrdil, není rozhodnutí.
- Když **dokončíme milník**, zapiš ho do „Poslední milníky“.
- Když narazíš na **riziko, bloker nebo dočasné řešení**, přidej ho do „Důležité věci“.
- Nový příkaz nebo konvenci zapiš do `AGENTS.md`, změnu architektury do `docs/DESIGN.md`.
- Na konci většího bloku práce (nebo když se uživatel loučí) nabídni `/project-docs sync`.
