# remio

@AGENTS.md

> Účel a rozsah: [docs/PROJECT.md](docs/PROJECT.md) · Architektura: [docs/DESIGN.md](docs/DESIGN.md) · Sync: [docs/SYNC.md](docs/SYNC.md) · Datový model: [docs/DATA-MODEL.md](docs/DATA-MODEL.md) · Server: [docs/SERVER.md](docs/SERVER.md) · Poznámky: [docs/NOTES.md](docs/NOTES.md) · Poznámky na Androidu: [docs/ANDROID-NOTES.md](docs/ANDROID-NOTES.md) · Kalendář: [docs/CALENDAR.md](docs/CALENDAR.md) · Apple: [docs/APPLE.md](docs/APPLE.md) · App Store: [docs/APP-STORE.md](docs/APP-STORE.md) · Google Play: [docs/GOOGLE-PLAY.md](docs/GOOGLE-PLAY.md) · API: [api/openapi.yaml](api/openapi.yaml) · Rozhodnutí: [docs/decisions.md](docs/decisions.md) · Historie: [docs/history.md](docs/history.md)

## Stav projektu

**Aktualizováno:** 2026-12-23
**Fáze:** Server, web, Android a Apple klient (iPhone, iPad, Mac) hotové, místní účty nasazené, vydané verze 0.1.2 a 0.1.3
**Cíl fáze:** Kalendář (D-089 až D-103): `cal-core` a server, pak klienty; souběžně vydání Apple klienta v App Store a ověření na zařízeních.

### Rozpracováno
- [ ] Kalendář (D-089 až D-103): funkce a etapy dohodnuté 2026-12-19, plán v `docs/CALENDAR.md`. Návrh obrazovek etapy 1 je v artefaktu na stránce Kalendář (46 obrazovek), prošel kontrolou podle HIG (Apple) a kontrolou detailů (web, Android), pravidla v D-103. Na větvi `calendar` hotové `cal-core`, server, web (kroky 1 a 2), Android a Apple (kroky 1 a 2) a bezpečnostní audit s opravami. Etapa 2 začala: server má odběr kalendáře z adresy (migrace 0022), svátky (D-104, migrace 0023) účastníky z remia s odpovědí (D-091, migrace 0024) a CalDAV klienta (D-093, migrace 0025, ověřeno proti Radicale). Klienty etapy 2: web (odběry, svátky, účastníci, CalDAV, administrace), Android a Apple (totéž bez administrace) napsané. Etapa 2 ověřená na emulátoru a v simulátoru. Etapa 3 začala CalDAV serverem (D-105, migrace 0026) se správou hesel pro aplikace na webu, Androidu a Apple a s profilem pro Apple zařízení (D-106, migrace 0027). `security-audit` plochy `/dav/` s opravami hotový. Pozvánky e-mailem (D-107, migrace 0028) napsané na serveru, webu, Androidu a Apple. Volný čas a rezervační stránky (D-108, migrace 0030): návrh v artefaktu (stránka Rezervace), server, web, Android a Apple hotové. `security-audit` stránek `/b/` a `/bm/` s opravami hotový (migrace 0031). Další krok: ověření CalDAV serveru s Apple Kalendářem, Thunderbirdem a DAVx⁵ a doručení pozvánek skutečným SMTP.
- [ ] Vydání Apple klienta (iPad, iPhone, D-066 až D-076, D-080, D-087): klient hotový, podklady pro App Store hotové (`docs/APP-STORE.md`). Zbývá: zapnout GitHub Pages (marketingová adresa), majitel podepíše a nahraje iOS i Mac build do TestFlightu, ověření na iPhonu a iPadu, demo účet s poznámkami pro App Review a odeslání k review. Neověřeno na zařízení: push z ostrého serveru, tichý push a akce Hotovo a Odložit, AlarmKit, OIDC a registrace v aplikaci, tažení prstem a zkratky naživo; u poznámek psaní offline, živá změna při psaní, vložení souboru z Files a vlastní kurzor viděný na webu, iPad na výšku s panelem Informace. Seznam v `docs/APPLE.md` (Do vydání).
- [ ] Mac aplikace (D-081, D-082): úkoly, okna, lišta, nastavení, alarm a poznámky napsané a ověřené proti serveru v dockeru (poznámky 2026-12-13, sdílené jádro editoru s iOS). DMG se Sparkle je napsané (D-088), chybí secrets, klíč Sparkle a první zkouška tagem. Zbývá u poznámek ověřit přílohy, komentáře, sdílení, hledání, export a import a iPhone po změně jádra, doplnit patičku s počtem slov, Historii ⌥⌘Y a Kopírovat odkaz; pak vydání přes `mac-vX.Y.Z` se Sparkle (postup v `docs/APPLE.md`, Mac).
- [ ] Android UnifiedPush (D-086, verze 0.1.20): napsané, `core` testy a debug build prochází, aplikace na emulátoru startuje, v `main` (86a446a). Zbývá ověřit s ntfy na zařízení (registrace, okamžitý sync, přiřazení, přepnutí FCM ↔ UnifiedPush) a přihlášení po upgradu ze 0.1.19 (Tink zvednutý na 1.24.0 kvůli connectoru). Server s D-086 je nasazený. Detaily v `docs/ANDROID.md`.
- [ ] Android poznámky (D-064): kroky 2 až 5 a bezpečnostní opravy v `main`, offline cache ve verzi 0.1.14. Offline cache hotová (strom a otevřené poznámky v Roomu, viz `docs/ANDROID.md`), ale neověřená na zařízení ani emulátoru (včetně migrace Room 1 na 2). Zbývá zapínání značek, ukotvené komentáře, vzdálené kurzory; neověřeno nahrání obrázku a souboru, import a export, tmavý režim, skládací rozložení, Backspace na softwarové klávesnici.
- [ ] Poznámky na webu a serveru (etapy 1 až 3) jsou v `main`: zbývá `security-audit` nových ploch etapy 3 a zkouška ve dvou prohlížečích (stav v `docs/NOTES.md`).
- [ ] GitHub, jen v UI: ruleset `Release tags` má `refs/tags/v-*` místo `v*`, takže tagy `vX.Y.Z` nejsou chráněné (ověřeno 2026-12-11).
- [ ] Ověření na zařízení: push FCM, připomínky a naléhavý alarm, kalendář, skládací rozložení na Z Fold (tmavý režim, plynulost).
- [ ] Ověření serveru naostro: push APNs a FCM, zkušební obnova ze zálohy, „Zkušební prohlídka webu“ v `docs/OPERATIONS.md`, SSE přes NPM.
- [ ] GitHub Pages (jen UI): Settings › Pages › Source GitHub Actions, pak spustit `pages` ručně. Volitelně proměnné `GOATCOUNTER`, `PLAY_URL`, `APPSTORE_URL`, `MAC_URL` (D-085).
- [ ] Organizace `lufigo` (jen UI): 2FA, rozpočet 0 $ pro Actions a Packages, seznam povolených akcí (GitHub a `docker/*`).

### Další kroky
1. Kalendář podle `docs/CALENDAR.md`: `cal-core` v Rustu (UniFFI a WASM, D-098), server (entity v syncu, ICS, sdílení), pak web, Android a Apple současně (D-089). Později Windows a Linux (D-052).
2. Na weby-de přejít z buildu ze zdrojáků na `docker compose pull && up -d` z ghcr.io (D-044), pokud se tak ještě nestalo (?).
3. Dependabot upozornění č. 2 (`minimatch`, nízká závažnost).
4. Rozhodnout otevřené: výchozí seznam při rychlém zadání, server push pro floating time, rotace podpisového klíče tokenů.
5. Volitelně web: gesta na mobilu, testy komponent nebo e2e, PNG ikona pro iOS, novější Node (`node:26` nemá corepack).

### Poslední milníky
- 2026-12-23 – Administrace: karta Upozornění na přehledu (D-114, migrace 0032), testy serveru a webu prochází, nasazeno na weby-de, se skutečným relay a kartu po přihlášení neověřené
- 2026-12-22 – Nový návrh kalendáře na webu (PR 27) a Apple (`remio-apple` PR 5) sloučený do `main`: pohledy, zobrazení a úprava události, Rezervace, Volný čas, okna kalendářů; web nasazený na weby-de, Apple na zařízeních neověřený
- 2026-12-21 – Web: tažení a přesun událostí v týdnu i měsíci, výchozí pohled a výchozí kalendář v nastavení (`calendar_view`, `default_calendar_id` v `/me`), cesta zpět z Rezervací, jednotné šipky roletek, hledání podle D-111; ověřeno proti serveru v dockeru, nasazeno na weby-de (PR 23)
- 2026-12-21 – Apple: poznámky, kalendář a přepínač modulů ve všech buildech (odstraněný příznak `notesEnabled`, v Release dosud chyběly), `mac-feed` bez `xmllint` (beta 2 kvůli tomu neměla feed), tag `mac-v1.1.0-beta.3` v `lufigo/remio-apple`
- 2026-12-21 – Betaverze tagem `-beta.N` v `release.yml` a `mac-feed.yml` (D-109): předběžné vydání, image bez `latest`, APK a AAB, DMG v kanálu Sparkle `beta` s přepínačem na Macu; neověřené na GitHubu
- 2026-12-20 – Kalendář etapa 3, krok 3: rezervace na Androidu (0.1.24) a Apple (Plánování v panelu, Rezervace, Volný čas, editor typu, žádosti, Najít čas, na Macu panel v Nastavení), ověřeno na emulátoru a na iPadu v simulátoru proti serveru v dockeru
- 2026-12-20 – Kalendář etapa 3, krok 3: rezervace na webu (Volný čas, typy schůzek, žádosti, Najít čas z detailu události, vypínače v administraci), server bere `exclude_event_id` u obsazenosti; ověřeno proti serveru v dockeru
- 2026-12-20 – Kalendář: `security-audit` rezervačních stránek `/b/` a `/bm/` bez vysokých nálezů; limit 50 rezervací na stránku za den, nejvýš 3 přesuny hostem (migrace 0031), odmítnutí formulářů z cizích webů, jen řetězce ve vstupu, jméno a odpovědi bez řídicích znaků
- 2026-12-20 – Kalendář etapa 3, krok 3: volný čas a rezervační stránky na serveru (D-108, migrace 0030): obsazenost a Najít čas jen u sdílejících, typy schůzek s náhodným vyměnitelným odkazem, společně a střídavě, schvalování, veřejná stránka `/b/` a správa rezervace hostem `/bm/`, e-maily s `.ics`; návrh 27 obrazovek na stránce Rezervace v artefaktu
- 2026-12-20 – Kalendář etapa 3: `security-audit` pozvánek e-mailem (stránka `/i/` a odesílání), bez vysokých nálezů; limity na adresu a server, adresa organizátora jen ověřená, „(remio)“ v odesílateli, zablokovaný účet nic nepošle, počítání před odesláním, vlastní CSP stránky (migrace 0029)
- 2026-12-20 – Kalendář etapa 3, krok 2: pozvánky e-mailem (iMIP, D-107): host `event_guest`, fronta s minutou klidu a opakováním, REQUEST, aktualizace se SEQUENCE a CANCEL, stránka s odpovědí `/i/`, limity 50 hostů a 100 e-mailů denně, vypínač v administraci (migrace 0028); web, Android a Apple v sekci Účastníci; doručení skutečným SMTP neověřené
- 2026-12-20 – Kalendář etapa 3: `security-audit` plochy `/dav/`, hesel pro aplikace a odkazu na profil, opraveny dva vysoké nálezy (zahlcení XML parseru, nafukování odpovědí), střední (velikost PUT, kvadratické skládání, připomínky a pozvaní člena v kalendáři CalDAV vlastníka, soukromí přesunutých výskytů, podvržená adresa za proxy) a nízké; přehled v `docs/CALENDAR.md`
- 2026-12-20 – Kalendář etapa 3: profil `.mobileconfig` pro iPhone, iPad a Mac přes jednorázový odkaz (D-106), tlačítko v aplikaci i na webu; dotazy Apple Kalendáře, Thunderbirdu a DAVx⁵ přehrané skriptem proti CalDAV serveru bez chyby, profil v simulátoru iPadu rozpoznaný Safari
- 2026-12-20 – Kalendář etapa 3: hesla pro aplikace na Androidu (Účet › Aplikace kalendáře) a Apple (Účet › Aplikace kalendáře, na Macu karta v Nastavení), heslo jen jednou s kopírováním, zrušení s potvrzením; Apple ověřené v simulátoru iPadu proti testovacímu serveru včetně přihlášení k `/dav/` a 401 po zrušení
- 2026-12-20 – Kalendář etapa 3, krok 1: remio jako CalDAV server (`/dav/`, hesla pro aplikace, události jako VEVENT a seznamy jako VTODO přes sync engine, sync-collection, migrace 0026), web Nastavení › Aplikace kalendáře a přepínač v administraci; na větvi `calendar`, neověřeno se skutečnými aplikacemi (D-105)
- 2026-12-20 – Kalendář, etapa 2 ověřená na Android emulátoru a v simulátoru iPadu proti testovacímu serveru (pozvánky a odpovědi, svátky, odběr, chyby adres, kopie, osobní připomínky pozvaného); opravy: odběr bez názvu na Androidu, Vrátit u kopie, vlastní upozornění bez práva upravit, záhlaví a posun týdne na Apple
- 2026-12-20 – Kalendář, etapa 2 na Androidu a Apple: přidání odběru, svátků a účtu CalDAV, sekce Zdroj, kalendáře jen ke čtení s kopií, účastníci a pozvánky (ověřeno testy a buildy, ne proti serveru)
- 2026-12-20 – Kalendář, etapa 2 na webu: přidání odběru, svátků a účtu CalDAV, stav zdroje v nastavení kalendáře, kalendáře jen ke čtení s kopií, účastníci a pozvánky, stránka Kalendář v administraci
- 2026-12-20 – Kalendář, etapa 2: CalDAV klient na serveru (účet s šifrovaným heslem, obousměrný sync, třícestné slučování po polích, If-Match a 412, řádky mimo model remia se zachovají), ověřený proti Radicale
- 2026-12-20 – Kalendář, etapa 2: účastníci z remia na serveru (pozvánka, odpověď, vlastní připomínky, „účastníci mohou upravovat“, kopie po smazání účtu organizátora)
- 2026-12-20 – Kalendář, etapa 2: svátky z `cal-core` pro sedm zemí jako kalendář jen ke čtení (D-104)
- 2026-12-20 – Kalendář, etapa 2: odběr kalendáře z adresy na serveru (jedno stažení pro všechny, šifrovaná adresa, jen veřejné https, limity pro admina); oprava UnifiedPush endpointu zapsaného jako IP adresa
- 2026-12-20 – Kalendář: krok 2 na Androidu (0.1.23) a Apple (vrstva úkolů, sdílení a nastavení, import .ics, připomínky událostí, tažení; Apple i hledání a Mac popover s nabídkou), Android ověřený na emulátoru
- 2026-12-20 – Kalendář: bezpečnostní audit větve `calendar` (security-audit, quick) a opravy: soukromí výjimek sérií v syncu, hledání, vazbách a importu, limity `cal-core` proti zahlcení serveru (RDATE a EXDATE, VTIMEZONE, DURATION, `bounds`), obnova WASM po pádu, Android a Apple zahodí obsah po přechodu na Obsazeno, generátor UniFFI ve vlastním target dir; testy serveru, webu, Androidu, Apple a `cal-core` prochází
- 2026-12-20 – Kalendář na Apple, krok 1 (větev `calendar`): přepínač tří modulů, sync kalendáře (GRDB), iPhone Agenda, Den a Měsíc, iPad a Mac se třemi sloupci a pohledem Týden, kalendáře, detail, nová událost a úprava, série, koš s Vrátit; Rust most a `cal-core` jako jedna statická knihovna `RemioFFI` (`apple/Tools/build-rust.sh`), jinak se Mac nesestavil; ověřeno buildem a testy, v simulátoru jen vykreslení
- 2026-12-20 – Kalendář na Androidu, krok 1 (větev `calendar`): přepínač tří modulů, sync kalendáře (Room 3), Agenda s malým měsícem, Den, Měsíc, panel Kalendáře, detail, nová událost a úprava, série jako bottom sheet, koš s Vrátit, Fold se dvěma panely; ověřeno na emulátoru proti serveru v dockeru
- 2026-12-20 – Kalendář na webu, krok 2: vrstva úkolů s přetažením, sdílení a role, odkaz ICS, import .ics i přetažením, události v ⌘K, tisk, převod úkol a událost (větev `calendar`)
- 2026-12-20 – Kalendář na webu, krok 1 (větev `calendar`): pohledy Den, Týden, Měsíc, Rok a Agenda, kalendáře, nová událost tažením, detail, série (Jen tato, Tato a další, Celá série), koš s Vrátit, `cal-core` jako WASM v prohlížeči (CSP `'wasm-unsafe-eval'`), ověřeno v prohlížeči proti image z větve
- 2026-12-20 – Místní účty (D-075) a Apple klient (iPad, iPhone, Mac) hotové, zbývá vydání v App Store
- 2026-12-19 – Kalendář: kontrola detailů webu a Androidu, opravy v artefaktu (popover od události, dotaz u série, výměna odkazu s potvrzením, přetažení .ics, navigace a predictive back na Androidu, tmavá agenda), pravidla v D-103
- 2026-12-19 – Kalendář: kontrola Apple obrazovek podle HIG, opravy (SF Symbols, 44 pt, Dynamic Type, tmavý režim, listy a systémový dialog na iPhonu) a dokreslené obrazovky iPadu a Macu (nabídka, nastavení, série, inspektor, sdílení)
- 2026-12-19 – Kalendář: pohyb a animace (D-102)
- 2026-12-19 – Kalendář: návrh obrazovek etapy 1 v artefaktu (stránka Kalendář: web, iPad, iPhone, Mac, Android a Z Fold)
- 2026-12-19 – Kalendář: dohodnutý rozsah, datový model, sdílení, připomínky, napojení (ICS, CalDAV) a rozhraní (D-089 až D-101)
- 2026-12-19 – Mac z GitHubu: cíl `Remio-DMG` se Sparkle 2.11.0, nabídka a Nastavení › Aktualizace, job `mac` v `release.yml` (Developer ID, notarizace, DMG, appcast), build projde; workflow a podpis neověřené (D-088)
- 2026-12-19 – Mac archiv: universal slice `yrs-bridge` (x86_64 i arm64), jinak linker u Release archivu selhal
- 2026-12-19 – App Store Connect: první verze s poznámkami a Macem (D-087), nové texty CZ a EN, štítek soukromí Device ID, PRIVACY.md s push relay, screenshoty iPhone 7, iPad 4 a Mac 3 na jazyk
- 2026-12-14 – Server s push přes relay (D-084) a UnifiedPush (D-086) nasazený na weby-de (migrace 0020), Android UnifiedPush ve verzi 0.1.20
- 2026-12-14 – Prezentační web v `site/` s workflow `pages.yml` (D-085), čeká na zapnutí Pages
- 2026-12-13 – Mac: poznámky (sdílené jádro editoru s iOS, `NSTextView` s TextKit 2, tři sloupce s inspektorem, nabídky Poznámka a Formát, poznámka v samostatném okně, víc dokumentů naráz v `NotesStore`), ověřeno proti serveru v dockeru
- 2026-12-13 – Mac: návrh v artefaktu (19 obrazovek na stránce Mac podle HIG: úkoly, poznámky, přihlášení, nastavení, lišta, rychlé zadání, alarm)
- 2026-12-13 – Mac: ujasněný rozsah a chování (D-082), distribuce DMG se Sparkle z `release.yml` na tag `mac-v*` (D-081)
- 2026-12-13 – Apple poznámky: panel Formát drží výběr, styl rozdělí zalomené řádky, první řádek podle stylu a nová poznámka začíná Nadpisem 1 (D-080), Informace na iPadu jako sloupec vedle rozdělení, stav synchronizace i v Poznámkách; ověřeno na iPadu a iPhonu v simulátoru
- 2026-12-13 – Apple poznámky na iPadu: Informace jako boční panel s vlastním titulkem, Historie v samostatném okně, nástroje formátu v liště podle návrhu, import přes vlastní výběr souborů (předtím se neotevřel), ověřeno na iPadu i iPhonu v simulátoru proti serveru v dockeru
- 2026-12-13 – Apple poznámky, krok 6: úkol z řádku, komentáře, historie s obnovou, šablony, sdílení kolekce i poznámky a veřejné odkazy, hledání přes poznámky i úkoly, export a import Markdownu, ověřeno na iPhonu v simulátoru proti serveru v dockeru
- 2026-12-13 – Apple poznámky, krok 5: vlastnosti (štítky pod titulkem, Informace s editorem podle typu a novou vlastností), obrázky v textu a soubory přes Quick Look, odkaz na poznámku a zmínka z lišty, zpětné odkazy, avatary a cizí kurzory přes pozice Yjs z mostu (`sticky_index`), ověřeno na iPhonu v simulátoru proti serveru v dockeru
- 2026-12-13 – Apple poznámky, krok 4: editor v jednom `UITextView` s TextKit 2 (převod `XmlFragment` na text a zpět po malých změnách, Enter a Backspace v seznamech, citacích a kódu, značky a styly z panelu Formát, kroužky úkolů, přejmenování z prvního řádku), `text_format` v mostu, ověřeno na iPhonu v simulátoru proti serveru v dockeru
- 2026-12-12 – Apple poznámky, krok 3: klient Hocuspocus nad `URLSessionWebSocketTask`, stav Yjs a neodeslané změny v GRDB, obsah poznámky živě jen ke čtení, ověřeno na iPhonu v simulátoru (živá změna, offline kopie, obnovené spojení)
- 2026-12-12 – Apple poznámky, krok 2: strom a koš přes REST, menu (duplikovat, přesunout, smazat s Vrátit, u složek a kolekcí přejmenovat a barva), offline kopie a živé načtení, obrazovky podle artefaktu, přepínač modulů v Debug buildu, ověřeno na iPhonu v simulátoru
- 2026-12-12 – Apple: začátek poznámek (D-076): most `yrs-bridge` přesunutý do kořene a sdílený s Androidem, XCFramework a Swift vazby skriptem s testy, server vrací ve stromu náhled a čas změny
- 2026-12-12 – Server: APNs na weby-de (klíč `.p8` v `secrets`, `APNS_*` v `.env`, produkční APNs, bundle `cz.remio.app`), server klíč načte, doručení zatím neověřené
- 2026-12-12 – Apple: screenshoty pro App Store (iPhone 6,9" a iPad 13", česky i anglicky, `apple/Tools/screenshots.py`), opravený titulek seznamu na iPhonu
- 2026-12-12 – Apple: krok 8, podklady pro App Store (ikona z Androidu, texty CZ a EN, štítky soukromí a přístupnosti, poznámky pro review, Release archiv bez podpisu prošel)
- 2026-12-12 – Apple: krok 7 (menu a klávesové zkratky iPadu, přesouvání úkolů tažením i z nabídky, přílohy přetažením, Dynamic Type, VoiceOver, Reduce Motion), ověřeno na iPadu v simulátoru
- 2026-12-11 – Apple: krok 6 (sdílení a přiřazení, chytré zadání s testy, značky, podúkoly, přílohy, koš, hledání, nastavení a smazání účtu v aplikaci)
- 2026-12-11 – Google Play: podklady k záznamu (texty CZ a EN, ikona, feature graphic, screenshoty telefonu a tabletu ve fastlane struktuře, návod k formulářům v `docs/GOOGLE-PLAY.md`)
- 2026-12-11 – Server: `DELETE /me` (sdílené seznamy a kolekce přejdou na člena, nesdílené se smažou, účet zůstane jako anonymní záznam `deleted`)
- 2026-12-11 – Apple: připomínky (lokální notifikace v okně 64, naléhavé přes AlarmKit nebo 5 opakování, akce Hotovo a Odložit, tichý push a sync na pozadí)
- 2026-12-11 – Apple: UI kroku 4 (panel s chytrými seznamy, seznamy, úkoly, detail, Vrátit po smazání), model a opakování v `RemioCore` s testy
- 2026-12-11 – Apple: sync (`SyncEngine`, pull/push, SSE), testy převzaté z Androidu, živá aktualizace ověřená v simulátoru
- 2026-12-11 – Apple: projekt v `apple/` (iOS 18, `RemioCore`, GRDB), přihlášení e-mailem a heslem ověřené v simulátoru; v artefaktu dokreslené chybějící obrazovky iPadu a iPhonu
- 2026-12-11 – Místní účty nasazené na weby-de (image postavený přímo na serveru z `main` 5ab77c2)
- 2026-12-11 – Android: místní účty (přihlášení heslem, registrace, zapomenuté heslo, účet a změna hesla), ověřeno na emulátoru proti serveru v dockeru (D-075)
- 2026-12-11 – Rozhodnuto: místní účty a obecný OIDC, nové pořadí, placená aplikace bez předvyplněného serveru (D-073 až D-075)
- 2026-12-11 – Apple klient rozhodnut: jeden projekt pro iPad, iPhone a později Mac, iOS 18, GRDB, App Store, smazání účtu, AlarmKit (D-066 až D-071)
- 2026-12-11 – Návrh iPad a iPhone: poznámky a přepínač aplikací v artefaktu (D-065)

### Důležité věci
- Mac 1.0.0 má v `SUFeedURL` starý feed `lufigo/remio/releases/download/mac-appcast/appcast.xml` (stojí na 1.0.0), nové buildy čtou feed v `lufigo/remio-apple`. Při finální 1.1.0 nahrát appcast i do starého feedu, jinak se 1.0.0 nikdy neaktualizuje.
- Android a `cal-core`: po změně `cal-core` dal inkrementální build jednou do APK starou `libcal_core.so` (pád `UnsatisfiedLinkError` při otevření kalendáře), přestože `core/build/calcore/jniLibs` byla nová. Po změně `cal-core` ověř symboly v APK nebo stav s `--rerun-tasks`. Na emulátoru jednou chyběl kalendář svátků (události ano, záznam kalendáře a členství ne, kurzor za nimi); po čistém přihlášení se ukázal a znovu se to zopakovat nepovedlo, příčina neznámá (možná chyba syncu).
- Google Play: zásady ochrany soukromí aplikací jsou zveřejněné v `PRIVACY.md` na GitHubu (při přidání smazání účtu do klientů upravit odstavec o smazání). Před odesláním chybí smazání účtu v Android aplikaci i webový odkaz (povinné u aplikací s registrací), anglický návod k instalaci serveru a schválení `USE_FULL_SCREEN_INTENT` (detaily v `docs/GOOGLE-PLAY.md`). Ikona v obchodě se generuje z `design/store/`.
- Android offline poznámky: strom a trash jsou v tabulce `meta` (klíče `notes.*`), stav Yjs každé otevřené poznámky v `note_docs` (limit 200, mažou se nejdéle neotevřené bez neodeslaných změn). Vytvoření, přesun a smazání uzlů i změna titulku zůstávají jen online. Odhlášení smaže i neodeslané offline změny poznámek.
- Android poznámky: server odmítne přístupový token s platností delší než asi 24 dní (přetečení časovače, WebSocket se hned zavře). Id z textu poznámky se do cest požadavků pouští jen v tvaru bez `..` (`NotesApi`, `bad_id`). Rust se pinuje v `yrs-bridge/rust-toolchain.toml` (most je od D-076 v kořeni repa), build běží s `--locked`.
- Kalendář, účastníci: pozvanému chodí v pullu události z kalendářů, jejichž není členem (s cizím `calendar_id`). Klienty to musí umět dřív, než server s migrací 0024 půjde na weby-de; hledání a osobní ICS odkaz pozvané události zatím nezahrnují.
- Poznámky: `sweepOrphans` by jejich soubory po dni smazal, WebSocket potřebuje kontrolu `Origin` a v NPM zapnuté Websockets Support (detaily v `docs/NOTES.md`).
- Repo `lufigo/remio` je veřejné a patří organizaci. Testy a build serveru se lokálně pouští v dockeru, na GitHubu běží jen release workflow. **Tag nikdy nevytvářej bez výslovného souhlasu majitele**, schválení buildu dělá majitel sám.
- Zabezpečení repa (D-045): Actions jen vybrané akce se SHA pinem, token `read`, rulesety na tagy a `main`, secret scanning, Dependabot. `pnpm-workspace.yaml` obsahuje override `esbuild@<0.25.0`.
- Na weby-de je od 2026-12-21 `TRUST_PROXY=10.10.10.23` (adresa NPM, ověřeno podvrženou hlavičkou); když se adresa NPM změní, všichni začnou sdílet jednu adresu a je potřeba ji upravit. Číselná hodnota (`1`, `2`) ve Fastify 5.12.8 nevěří žádné proxy, i když ji `.env.example` a `docs-pages` doporučují. Záloha `.env` před změnou je v `/opt/remio/backups/env-before-trust-proxy`.
- Na weby-de běží image postavený na serveru ze zdrojáků `main` 8ae1813 (PR 32, nasazeno 2026-12-23, migrace 0032, záloha `backups/db-20261223T103129Z.dump`, předchozí image `remio-rollback:pr27`; klíč kalendáře v `secrets/calendar.key`, D-100) pod jménem `ghcr.io/lufigo/remio:latest`. `docker compose pull` by ho přepsal starším vydáním 0.1.3 bez migrací 0017 až 0032, proto pull až po novém vydání. Zdrojáky se nahrávají přes `git archive HEAD | ssh weby-de 'tar -x --no-same-owner -C /opt/remio'` a submodul `git -C remio-core archive --prefix=remio-core/ HEAD | ssh weby-de 'tar -x --no-same-owner -C /opt/remio'`, pak záloha, `docker compose build server` a `docker compose up -d --force-recreate server` (samotné `up -d --build` kontejner jednou nepřestavělo, ověř čas startu). Staré složky `cal-core`, `yrs-bridge` a klientů v `/opt/remio` jsou nepoužité.
- Nasazení: ssh `weby-de`, `/opt/remio`, `https://remio.bitori.cz` za NPM (`TRUST_PROXY`, viz výše), OIDC přes PocketID. Tajemství jen v `/opt/remio/.env` a `/opt/remio/secrets`; složka `secrets` musí patřit uid 1000, jinak server padá.
- `google-services.json` a podpisový keystore nikdy v repu ani v chatu.
- Ikony jen z Tabler Icons (D-046), žádné emoji. Smazání úkolu a seznamu jde do koše s hláškou Vrátit, bez potvrzení.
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
