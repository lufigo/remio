# Kalendář

Třetí modul remia vedle úkolů a poznámek. Rozhodnutí: D-089 až D-103 v [decisions.md](decisions.md).

## Stav
- 2026-12-19: funkce a rozsah dohodnuté.
- 2026-12-19: návrh obrazovek etapy 1 v artefaktu „remio – návrh“ na stránce Kalendář (46 obrazovek: web 10, iPad 10, iPhone 8, Mac 10, Android 8 včetně Z Fold). Apple obrazovky prošly kontrolou podle HIG, web a Android kontrolou detailů, opravy jsou v artefaktu a pravidla v D-103 a v části Rozhraní.
- 2026-12-20: na větvi `calendar` začal `cal-core` a server (postup níže), pak web.
- 2026-12-20: etapa 2 začala serverem, odběr kalendáře z adresy, svátky a účastníci hotové (postup níže).

## Postup etapy 1
1. [x] `cal-core`: čas s pásmem (DST mezera a překryv podle RFC 5545), rozvinutí série s výjimkami, RDATE a EXDATE, rozsah série v UTC, popis pravidla česky a anglicky, sdílené vektory v `cal-core/tests/vectors/`, WASM pro Node a web.
2. [x] Server, sync: entity `calendar`, `calendar_member`, `event`, `event_alarm` v pull/push s `calendar_id`, `modules` v pullu, projekce `busy`, role, `raw_ical` jen zápis, UTC rozsah z `cal-core`, kontrola výjimek proti sérii, výchozí kalendář Osobní, sdílení `/calendars/:id/members`, smazání účtu, čištění po 30 dnech, migrace 0021, testy `server/test/calendar.test.ts`.
3. [x] `cal-core`: čtení a zápis iCal (VEVENT, VTIMEZONE, VALARM), korpus `.ics` v `cal-core/tests/ics/` (Google, Outlook, Apple, rozbitý soubor) s kontrolou zápisu a zpětného čtení.
3a. [x] Menší WASM: 2,5 MB na 1,38 MB, po gzipu 567 KB na 349 KB (vlastní parser RRULE bez `regex`, `wasm-opt`).
4. [x] Server: ICS export (tajný odkaz kalendáře a osobní odkaz, hash tokenu, ETag, limit), import `.ics` s náhledem, aktualizací podle UID a vrácením, vypínač exportu a limit importu pro admina, testy `server/test/calendar-ics.test.ts`.
4a. [x] Server: upozornění na změny ve sdílených kalendářích (`notify_changes`, fronta `calendar_notices`, push typu `calendar`), testy `server/test/calendar-notices.test.ts`.
4b. [x] Server: vazby mezi moduly (`links`, D-101) v syncu a hledání `/search` přes úkoly, události a poznámky, testy `server/test/links-search.test.ts`.
5. [x] UniFFI vazby pro Kotlin a Swift: typované záznamy, sdílené vektory běží i v Kotlinu a Swiftu.
6. [ ] Klienty: web, Android a Apple současně.
   - [x] Web, krok 1: modul v přepínači, data v syncu (`modules=tasks,calendar,links`), `cal-core` jako WASM načtený až v kalendáři, pohledy Den, Týden, Měsíc, Rok a Agenda, malý měsíc, kalendáře (nový, úprava, skrytí, smazání do koše), nová událost tažením a rychlým oknem, detail (časy, celý den, opakování, konec, čas na cestu, místo, videohovor, odkaz, osobní připomínky, dostupnost, stav, soukromá, barva, přesun do jiného kalendáře, poznámky), přesun a délka tažením po 15 minutách, dotaz u série (Jen tato, Tato a další, Celá série), mazání do koše s Vrátit, testy `web/test/calendar.test.ts`.
   - [x] Web, krok 2: vrstva úkolů (v pruhu celý den, s časem jako úzký řádek, kroužek, otevření, přetažení v týdnu i měsíci, vypnutí po seznamech), panel Sdílení a nastavení (členové a role, opuštění, upozornění na změny, výchozí připomínky, odkaz ICS s potvrzením výměny), import `.ics` z nabídky i přetažením s náhledem a Vrátit, události v ⌘K, tisk týdne, měsíce a agendy, převod úkol a událost s odkazem `converted` v obou detailech.
   - [x] Android, krok 1: modul v přepínači (tři moduly, i v liště na tabletu), data v syncu (`modules=tasks,calendar,links`, Room 3 se sloupcem `busy`, odstraněné kalendáře z `calendar_removed`), pohledy Agenda s malým měsícem, Den (týdenní pruh, celý den, hodiny, čára teď, posun dne gestem) a Měsíc (posun gestem), panel Kalendáře (nový, úprava, skrytí, smazání s Vrátit), detail (čas, opakování, čas na cestu, místo s Navigovat, videohovor s Připojit, odkaz, osobní připomínky, kalendář, poznámky), nová událost a úprava (datum a čas jako tonální tlačítka, celý den, opakování a konec, kalendář, připomínky, čas na cestu, místo, odkaz, poznámky, dotaz před zahozením změn), dotaz u série jako bottom sheet M3, mazání do koše s Vrátit, na Foldu a tabletu kalendář vedle detailu; port `calendar.ts` a `series.ts` do `core` s testy `CalendarModelTest`. Ověřeno na emulátoru proti serveru v dockeru.
   - [x] Apple, krok 1 (iPad, iPhone, Mac): modul v přepínači (⌥⌘3 na Macu), data v syncu (`modules=tasks,calendar,links`, GRDB migrace `v3` se sloupcem `busy`, odstraněné kalendáře z `calendar_removed`), na iPhonu Agenda, Den s týdenním pruhem a Měsíc v `NavigationStack`, na iPadu a Macu `NavigationSplitView` s malým měsícem a kalendáři v postranním panelu, pohledy Agenda, Den, Týden a Měsíc, detail v inspektoru, ⌘← ⌘→ a ⌘T bez animace, posun gestem s pružinou (bez ní při Reduce Motion); kalendáře (nový, úprava, skrytí, smazání s Vrátit), detail, nová událost a úprava (dotaz před zahozením, dotaz u série), mazání do koše s Vrátit; port `Calendar.kt` a `Series.kt` do `RemioCore` s testy `CalendarModelTests`, české texty v `Localizable.xcstrings`. Sestaví se pro simulátor, iOS zařízení i Mac (aplikace i `Remio-DMG`), `swift test` 179 testů. V simulátoru ověřené jen vykreslení a prázdný stav, ne práce s daty proti serveru.
   - [x] Android, krok 2 (verze 0.1.23): úkoly jako vrstva v Agendě, Dni a Měsíci (bez času v pruhu celodenních, s časem jako úzký řádek, hotové přeškrtnuté, kroužek dokončí, klepnutí otevře, vypínání po seznamech jen v zařízení), obrazovka Sdílení a nastavení kalendáře (lidé a role přes vyhledání uživatelů, opuštění kalendáře, upozornění na změny, výchozí upozornění pro časové a celodenní události, odkaz ICS ukázaný jednou s kopírováním, odběrem, podrobnostmi, výměnou a vypnutím s potvrzením), import .ics přes výběr souboru s náhledem (nové, změněné, beze změny, varování), volbou zapisovatelného kalendáře a Vrátit, převod úkol ↔ událost s vazbou `converted` a propojenými záznamy v obou detailech, osobní připomínky událostí v plánovači připomínek (přesné alarmy, naléhavé jako alarm, přeplánování po syncu, nejvýš 60 na 14 dní dopředu, `planEventReminders` v `core`) a přesun události tažením ve Dni (dlouhé podržení, zvednutí 1,02 s haptikou, kroky po 15 minutách, návrat se zprávou při odmítnutí). Testy `LayersTest`. Ověřeno na emulátoru proti testovacímu serveru; přidání člena, změna role, opuštění kalendáře, vypnutí odkazu ICS, naléhavé upozornění události a odmítnutý přesun zatím neověřené.
   - [x] Apple, krok 2: hledání v kalendáři (`.searchable`, nadcházející napřed, na Macu i v Hledat všude; série se řadí podle prvního data), na Macu popover události po kliknutí v týdnu a měsíci a nabídka Kalendář (⌘N, ⌘T, ⌘←/⌘→, ⌘1–⌘4 Den, Týden, Měsíc, Agenda, import ⇧⌘I), přesun tažením v Dni a Týdnu (na dotyk po dlouhém stisku s haptikou, zvednutí stínem a 1,02, kroky po 15 minutách, odmítnutý přesun se vrátí za 200 ms s hláškou, Reduce Motion bez zvednutí, VoiceOver akce o 15 minut) a přetažením na den v měsíci, vrstva úkolů (bez času v pruhu celodenních, s časem jako úzký řádek s obrysem, kroužek dokončí, klepnutí otevře, přepínač za seznam jen v zařízení), sdílení a nastavení kalendáře (členové a role, pozvání hledáním, opuštění, upozornění na změny, výchozí připomínky, odkaz ICS zobrazený jen jednou, výměna s potvrzením, vypnutí), import .ics z výběru souborů i přetažením na iPadu a Macu s náhledem a Vrátit, převod úkol ↔ událost s vazbou `converted` (v detailu úkolu sekce Kalendář s Vytvořit událost do výchozího kalendáře s jeho připomínkami, v detailu události sekce Úkoly s výběrem seznamu a Vrátit; propojené záznamy v obou detailech, otevření přepne modul), osobní připomínky událostí na 14 dní ve společném okně 64 notifikací s úkoly, naléhavé přes AlarmKit (na Macu zatím jen notifikace, bez okna alarmu). Logika v `RemioCore` (`CalendarLayer`, `CalendarAPI`) s testy `CalendarLayerTests`, `swift test` 194 testů, sestaví se pro iOS, Mac a DMG; v simulátoru jen obrazovka kalendáře bez dat (nástroj simulátoru nevyplní pole s heslem), tažení, popover, import, sdílení a připomínky zatím neověřené.

## Postup etapy 2
1. [x] Server: odběr kalendáře z adresy (D-093). Tabulka `calendar_sources` (jedno stažení adresy pro všechny odběratele), kalendář druhu `subscription` u každého odběratele zvlášť, stav `synced_at` a `sync_error` v syncu, události jen ke čtení (`read_only_calendar`), úloha každou minutu, adresa šifrovaná (D-100), vypínač a limity pro admina, smazání účtu, migrace 0022, testy `server/test/calendar-subscription.test.ts`.
2. [x] Server: svátky (D-104). `cal-core/src/holidays.rs` (CZ, SK, PL, DE, AT, GB, US), kalendář druhu `holidays`, denní obnova, migrace 0023, testy v Rustu a `server/test/calendar-holidays.test.ts`.
3. [x] Server: účastníci z remia s odpovědí (D-091). Entita `event_attendee`, pole události `attendees_can_edit`, pozvánka push, upozornění na změny, vlastní připomínky, kopie při smazání účtu organizátora, `GET /calendars/:id/events/:eventId/attendees`, migrace 0024, testy `server/test/calendar-attendees.test.ts`.
4. [ ] Server: CalDAV klient (D-093, D-100).
5. [ ] Klienty (web, Android, Apple): odběr a jeho stav, Zkopírovat do mého kalendáře, svátky, kalendáře jen ke čtení podle druhu, účastníci (pozvat, odpovědět, zobrazit pozvané události v kalendáři podle `display_calendar_id`), kalendáře zařízení, zrcadlení na Androidu, zápis ze schůzky, chytré zadání, lišta na Macu; administrace (vypínač a limity odběrů).

## Etapy (každá na všech klientech, D-089)

### Etapa 1 – samostatný kalendář
- Kalendáře: název, barva, ikona (Tabler), pořadí, skrytí, smazání do koše (D-042).
- Události: název, místo (text, otevření v Mapách), poznámky, začátek a konec s pásmem, celodenní a vícedenní, RRULE s výjimkami, stav, dostupnost, vlastní barva, URL, odkaz na videohovor s tlačítkem Připojit, přílohy.
- Připomínky: osobní, výchozí za kalendář, volitelně naléhavé (D-092).
- Pohledy: den, týden, měsíc, rok, agenda (D-094).
- Úkoly jako vrstva s odškrtnutím a přetažením.
- Sdílení: role Obsazeno, Čte, Upravuje, soukromé události (D-091).
- ICS export: tajná adresa za kalendář a souhrnný osobní odkaz (D-093).
- Import `.ics` s náhledem a aktualizací podle UID.
- Hledání napříč moduly, zkratky, tažení v mřížce.
- Koš s volbou u sérií, převod úkol a událost, upozornění na změny ve sdílených kalendářích.
- Čísla týdnů, první den týdne, duplikace a přesun mezi kalendáři, čas na cestu, šablony, pásma po zapnutí podpory.
- Výchozí kalendář „Osobní“, vypínače a limity ve správě instance (D-096).

### Etapa 2 – napojení na svět
- Odběr ICS přes URL (server, 1 h, jen veřejné https), české a další svátky.
- CalDAV klient na serveru, LWW po polích třícestným sloučením.
- Lokální kalendáře zařízení (EventKit, Calendar Provider), zrcadlení do Calendar Provideru na Androidu.
- Účastníci z remia s odpovědí.
- Poznámka k události („Zápis ze schůzky“), události z textu poznámky.
- Chytré zadání a společné rychlé zadání úkolů a událostí, lišta na Macu s nejbližší událostí.

### Etapa 3
- remio jako CalDAV server.
- Pozvánky e-mailem (iMIP) přes SMTP z D-075.
- Volný čas (opt-in) a plná rezervační stránka: kolektivní a rotační typy, vlastní otázky, schvalování, přeplánování (D-097).

### v1.1
- Widgety Dnes a Nadcházející (D-038), App Intents a Spotlight.

## Technický základ (D-098, D-100)
- Crate `cal-core` v kořeni repa: RRULE, pásma, iCal; UniFFI pro Kotlin a Swift, WASM pro web a server.
- Sync: nové entity v pull/push, oříznutá projekce pro roli Obsazeno a soukromé, `modules` v pullu.
- Údaje CalDAV šifrované klíčem v `secrets`, ICS tokeny jen jako hash.
- Výjimky dědí nepřepsaná pole, „tato a další“ rozdělí klient (`split_from`), vazby mezi moduly v obecné tabulce `links` (D-101).
- Testy: vektory v Rustu, korpus `.ics`, CalDAV proti Radicale a Nextcloudu.

### Jak to je v kódu
- `cal-core/`: Rust, toolchain v `cal-core/rust-toolchain.toml`. Testy `cd cal-core && cargo test --locked`, WASM `cal-core/tools/build-wasm.sh` (potřebuje `wasm-bindgen-cli` 0.2.130), výstup v `cal-core/pkg/node` a `pkg/web` mimo git. S `wasm-opt` (Binaryen) na cestě skript WASM ještě zmenší, bez něj projde také. Text RRULE čte vlastní parser `src/rule.rs` se stejnými pravidly jako crate `rrule`; jeho parser potřebuje `regex`, který byl asi třetina WASM. Test parser porovnává s původním. Zbytek tvoří hlavně tabulky všech pásem IANA z `chrono-tz` (asi 0,9 MB před kompresí), které jádro potřebuje celé. `opt-level = "z"` by ušetřil jen 3 % a série rozbaluje asi o 70 % pomaleji. Rozhraní je JSON dovnitř i ven (`expand`, `bounds`, `validate`, `describe`, `ics_parse`, `ics_write`), chyba jako `{"error":{"code","message"}}`.
- iCal (`cal-core/src/ical/`): čtení je benevolentní a každou opravu nebo vynechanou událost vrátí ve `warnings` pro náhled importu (chybějící UID dostane stabilní náhradní, konec před začátkem skončí v začátku, celodenní událost s časovým koncem dostane datum, MINUTELY a SECONDLY se přeskočí, duplicitní UID vyhraje vyšší SEQUENCE). Pásma: IANA, s předponou (`/mozilla.org/…/Europe/Prague`), jména z Windows (Outlook), jinak podle VTIMEZONE: shoda s pásmem IANA se stejnými posuny (přednost má město z TZID), bez shody převod na UTC, bez VTIMEZONE plovoucí čas. `recurrence_id`, RDATE a EXDATE se převádějí do pásma série. Připomínky: posun od začátku v minutách (RELATED=END se přepočte) nebo pevný čas; e-mailové, `ACTION:NONE` a Apple výchozí z roku 1976 se vynechají. Původní VEVENT jde do `raw` (do 100 kB).
- Zápis: CRLF, zalomení po 75 bajtech, VTIMEZONE pro každé použité pásmo (přechody od prvního roku událostí a roční pravidlo do budoucna), UNTIL podle RFC 5545 (UTC u času s pásmem, datum u celodenních), NAME, COLOR a CONFERENCE z RFC 7986 vedle X- vlastností, `REFRESH-INTERVAL` pro odkaz k odběru.
- UniFFI (`cal-core/src/ffi.rs`, feature `uniffi`): stejné volání jako WASM (`expand`, `bounds`, `validate`, `describe`, `ics_parse`, `ics_write`) plus `is_known_zone`, ale s typovanými záznamy z `api.rs` a `ical/mod.rs` místo JSON. Nepovinná pole mají výchozí hodnoty, chyba je `CalCoreError` (Kotlin `CalCoreException`) s variantou podle kódu (`InvalidTime`, `UnknownZone`, `InvalidRule`, `InvalidEvent`, `InvalidInput`). Feature `bindgen` přidá generátor `uniffi-bindgen`. WASM ani server UniFFI nepotřebují.
- Android: `remio-android/core/build.gradle.kts` staví `yrs-bridge` i `cal-core` jednou funkcí `rustCrate` (úlohy `calcoreHostLib`, `calcoreAndroidLibs`, `calcoreKotlin`), vazby v balíčku `uniffi.cal_core`, test `CalCoreTest` čte vektory z `cal-core/tests/vectors`.
- Apple (původně): `apple/Tools/build-cal-core.sh` (kopie `build-yrs.sh`) sestavil `CalCoreFFI.xcframework` a modul `CalCore` v balíčku `RemioCore`, test `CalCoreTests`. Hlavičky jsou v podsložce `cal_coreFFI`, protože `module.modulemap` mostu už leží v kořeni sloučené složky `include` a SwiftPM by je přepsal. Dvě statické knihovny z Rustu vedle sebe `swift test` slinkoval, ale aplikace pro Mac ne (zdvojené `rust_eh_personality` ze dvou kopií std), proto od Apple kroku 1 staví `apple/Tools/build-rust.sh` obě crate jako jednu knihovnu `RemioFFI.xcframework` z crate `apple/RustFFI`.
- Server načte WASM v `server/src/lib/cal-core.ts` (cesta `CAL_CORE_JS`, jinak z repa, v image `/app/cal-core/node`). Image staví `cal-core` ve vlastní fázi Dockerfile, `release.yml` pouští testy `cal-core` před testy serveru.
- Časy události: `start` a `end` jako `YYYY-MM-DD` (celodenní, konec výlučný) nebo `YYYY-MM-DDTHH:MM[:SS]` s pásmem v `start_tz` a `end_tz` (bez pásma floating). `start_utc` a `end_utc` počítá server pro dotazy na rozsah, u nekonečné série je `end_utc` prázdné, u floating a celodenních je rozsah rozšířený o 14 h na obě strany.
- ICS export (`server/src/modules/calendar/feeds.ts`, tabulka `ics_feeds`): odkaz kalendáře zapíná a vyměňuje jen vlastník (`/calendars/:id/ics`), osobní odkaz má každý (`/me/ics`) se všemi neskrytými kalendáři, svými připomínkami a volitelně nehotovými úkoly s datem (floating čas). Token má 256 bitů, v DB je jen sha256, adresa (`https` i `webcal`) se vrátí jen při vytvoření nebo výměně. Veřejné `GET /api/v1/ics/<token>.ics`: soukromé události v odkazu kalendáře vždy jako Obsazeno, v osobním odkazu jen cizí; podrobnost `busy` ukáže jen časy. ETag z obsahu (DTSTAMP je poslední změna, takže nezměněný kalendář má stejný soubor), `Cache-Control: private, max-age=300`, 30 požadavků za minutu, `fetched_at` nejvýš po 5 minutách, token v logu jako `:token`. Neplatný, vyměněný a vypnutý odkaz, smazaný kalendář, smazaný účet i vypnutý export vrací 404.
- Import (`server/src/modules/calendar/import.ts`): `POST /calendars/:id/import/preview` nic nezapíše a vrátí počty nových, změněných a stejných (podle UID a `recurrence_id`), u změněných seznam polí, a varování z `cal-core`. `POST /calendars/:id/import` (Vlastník a Upravuje, jen `local` kalendář) pod stejným zámkem jako push: nové události dostanou `import_id`, výjimky se navážou na sérii ze souboru i z kalendáře, změněná pole se přepíšou se serverovým HLC, připomínky ze souboru dostane jen importující. Výjimka bez série se uloží jako samostatná událost. `POST /calendars/:id/import/:importId/undo` pošle do koše, co import vytvořil; aktualizované události zůstanou. Limit velikosti nastavuje admin (`/admin/calendar`, výchozí 20 MB, nejvýš 25 MB kvůli limitu 30 MB na proxy), stejně jako vypínač exportu.
- Web (`web/src/lib/calendar.ts`, `series.ts`, `calcore.ts`, komponenty v `web/src/components/calendar/`): záznamy kalendáře drží store stejně jako úkoly, kontejner `calendar_id` ukládá do `list_id` a při pushi ho posílá zpět jako `calendar_id`. Výskyty rozvíjí `cal-core` po masterech s jejich výjimkami a výsledek si pamatuje podle HLC polí. Výjimka nese jen změněná pole a zbytek dědí z mastera. Časy se zobrazují v pásmu prohlížeče a zapisují v pásmu události, floating zůstává floating. „Jen tato“ vytvoří výjimku, „Tato a další“ nastaví staré sérii UNTIL minutu před výskytem (u COUNT rozdělí počet), založí novou sérii s novým UID a `split_from` a přesune EXDATE a výjimky po bodu rozdělení. „Celá série“ posune mastera, EXDATE i výjimky o stejný rozdíl; výjimky se kvůli neměnnému `recurrence_id` smažou a vzniknou znovu. Smazání jednoho výskytu je EXDATE. Přesun do jiného kalendáře je kopie a smazání originálu, protože kontejner se měnit nedá. Nová událost dostane osobní připomínky podle výchozích členství (D-092). Zkratky: D, W, M, Y, A pohledy, T dnes, šipky vlevo a vpravo, N nová událost, Esc zavře (⌘1 až ⌘4 v prohlížeči přepínají karty).
- Web, krok 2: vrstvu úkolů počítá `taskItems` v `calendar.ts` z úkolů s datem (i splněných, ty přeškrtnuté), vypnuté seznamy si prohlížeč pamatuje v `localStorage` (`remio.cal.tasksOff`), na serveru nic. Úkol se táhne nativním drag and drop (`components/calendar/dnd.ts`), v mřížce dostane den a čas po 15 minutách, v pruhu celý den a v měsíci jen den (čas zůstane). Převod (`convertTaskToEvent`, `convertEventToTask`) pošle v jedné dávce nový záznam a `link` s `kind: converted`; link nemá kontejner, takže se posílá bez `list_id` i `calendar_id`. Úkol z události dostane místní datum a čas výskytu v pásmu prohlížeče a místo v poznámkách, událost z úkolu hodinu od času úkolu (bez času celý den, bez data dnes) s výchozími připomínkami kalendáře. Napravo je vždy jen jeden panel: otevření události zavře nastavení kalendáře i úkol. Import čte soubor v prohlížeči a posílá text na `/import/preview` a `/import`, nabízí jen místní kalendáře s právem zápisu. Tisk skryje postranní panel, detail a ovládání, týden zhustí na 24 × 1,625 rem, aby se vešel na stránku A4.
- Android, krok 1 (`core/.../calendar/Calendar.kt` a `Series.kt`, `app/.../CalendarViewModel.kt`, `ui/Cal*.kt`): stejná logika jako web, přepsaná do Kotlinu; výskyty rozvíjí `cal-core` přes UniFFI mimo hlavní vlákno. Záznamy kalendáře se ukládají s `listId` = id kalendáře a při pushi jdou jako `calendar_id` (`Rec.normalized`, `Change.calendarId`). Instalace, která dřív tahala jen úkoly, začne kurzor jednou od nuly (`meta` klíč `modules`), lokální záznamy zůstanou. Navigace: `calendar:`, `event:<id>@<rid>`, `eventedit:` a `eventnew:<datum nebo datum a čas>`; na širokém rozložení drží kalendář vlevo a detail nebo formulář v panelu vpravo. Odkazy z události (videohovor, URL) se otevírají jen jako `http` a `https`, protože pocházejí i od jiných lidí a z importu. Krok 2 viz výš; vrstvu úkolů, převod a plán připomínek počítá `core/.../calendar/Layers.kt`, sdílení je `ui/CalShare.kt`.
- Apple, krok 1 (`RemioCore/Calendar/CalendarModel.swift` a `Series.swift`, `Remio/Calendar/`): stejná logika jako Android, výskyty rozvíjí `cal-core` přes UniFFI s mezipamětí. Záznamy kalendáře nesou `calendar_id` (`Rec` dekóduje `list_id ?? calendar_id ?? id`, `Change.encode` posílá `calendar_id` u entit kalendáře), meta klíč `modules` jednou vynuluje kurzor. Odkazy z události se otevírají jen jako `http` a `https` s hostem, bez údajů v URL a do 2048 znaků (`safeWebURL`). Rust most a `cal-core` jdou do aplikace jako jedna statická knihovna (`apple/Tools/build-rust.sh`, viz výš). Krok 2 viz výš (`RemioCore/Calendar/CalendarLayer.swift`, `Net/CalendarAPI.swift`, `Remio/Calendar/CalendarSearch.swift`, `CalendarShareView.swift`, `ImportIcsView.swift`). Převod úkol a událost je v `ConvertViews.swift` (`eventFromTask`, `taskFromEvent`, `linksOf` v `CalendarLayer.swift`, vazby v `CalData.links`). Zbývá ověření s daty v simulátoru a na zařízení a okno alarmu pro naléhavé události na Macu.
- Odběr (`server/src/modules/calendar/subscriptions.ts`, `fetch.ts`, D-093): `POST /calendars/subscriptions` adresu znormalizuje (`webcal` a `webcals` na `https`, bez fragmentu, bez jména a hesla v adrese, nejvýš 2048 znaků), stáhne ji hned (chybná adresa selže tady, ne potichu v úloze) a založí kalendář druhu `subscription` se jménem z `X-WR-CALNAME`, jinak podle hostu, a bez výchozích připomínek. Stejnou adresu stahuje server jednou pro všechny (`calendar_sources`, hledá se podle HMAC adresy), každý odběratel má ale vlastní kalendář s vlastními událostmi, takže sdílení, skrytí i připomínky fungují jako u ostatních kalendářů. Soubor se zapíše jako import podle UID a `recurrence_id`: nové, změněné (serverový HLC) a události, které ze souboru zmizely, jdou do koše. Push události do takového kalendáře server odmítne (`read_only_calendar`, i vlastníkovi a členovi s Upravuje), osobní připomínky, jméno a barva kalendáře se měnit dají. Úloha `calendar-subscriptions` běží každou minutu, vezme nejvýš 10 splatných adres (`for update skip locked`, zabrané na 10 minut) a posílá `If-None-Match` a `If-Modified-Since`; stejný obsah bez ETagu pozná podle sha256 těla. Interval je nejkratší z odběratelů (15 min až 1 den, výchozí 1 h, dolní mez nastavuje admin), po chybě se zdvojuje až na den. Chyba (`timeout`, `http`, `too_large`, `not_ics`, `not_public`, `network`) jde do `sync_error` kalendáře, události zůstanou. `synced_at` se bez změny obsahu přepíše nejvýš jednou za den, aby hodinový odběr neposílal kalendář pořád znovu. Stažení: jen `https`, adresa ověřená po DNS a spojení přesně na ni (`safeLookup` z D-086), adresa zapsaná číslem se kontroluje zvlášť (Node pro ni `lookup` nevolá), nejvýš 3 přesměrování a každé znovu ověřené, 30 s celkem, velikost podle limitu importu i po rozbalení gzipu. Adresu vrací `GET /calendars/:id/subscription` jen vlastníkovi, protože bývá v ní tajný token (Google, iCloud). `PATCH` mění interval, `POST …/refresh` stáhne hned, nejvýš jednou za minutu. Admin (`/admin/calendar`): `external` (vypne zakládání i stahování), `subscriptions_max` (výchozí 20 na uživatele) a `refresh_min_min` (výchozí 15 minut). Smazání účtu pošle jeho odběry do koše i u členů a nepoužívanou adresu smaže; úklid smaže adresu, na kterou už nic neukazuje.
- Svátky (`cal-core/src/holidays.rs`, `server/src/modules/calendar/holidays.ts`, D-104): `holidays(region, from, to, lang)` vrací `{date, key, name, day_off}` po dnech, nejvýš 50 let naráz, a `holiday_regions(lang)` seznam zemí (WASM i UniFFI). Velikonoce podle gregoriánského algoritmu, Spojené království s náhradními dny a jednorázovými svátky od roku 2000, USA s dny „observed“, Německo jen celostátní. Server: `GET /calendars/holidays/regions` (v jazyce uživatele), `POST /calendars/holidays {region, name?, color?}` založí kalendář `holidays` s `holiday_region` (v syncu jen server), jménem „Svátky (Česko)“, červenou barvou a bez výchozích připomínek. Události jsou celodenní s dostupností Volno, UID `cz-2026-easter_monday@holidays.remio`, a zapisují se stejně jako odběr (`applyFeed`), takže jsou jen ke čtení a změny se propíšou. Úloha `calendar-holidays` běží při startu a pak denně.
- Klíč (`server/src/lib/secretbox.ts`, D-100): AES-256-GCM, soubor `CALENDAR_KEY_FILE` (výchozí `/secrets/calendar.key`, 32 bajtů v base64, `openssl rand -base64 32`). Bez něj si server při prvním startu vytvoří `calendar.key` v `DATA_DIR`. Ztráta klíče znamená zadat adresy (a později hesla CalDAV) znovu, záloha databáze bez klíče je neprozradí.
- Účastníci (`server/src/modules/calendar/attendees.ts`, D-091): událost zůstává v kalendáři organizátora, každý pozvaný má řádek `event_attendee` ve stejném kalendáři (`event_id` jen master nebo samostatná událost, `user_id`, `response` needs_action, accepted, tentative, declined, `display_calendar_id`, `invited_by` jen server). Zve a ruší pozvání Vlastník a Upravuje, kdo vidí obsah události (cizí soukromou ne), nejvýš 100 pozvaných, ne sebe, ne do kalendáře jiného druhu než `local`. Odpověď a `display_calendar_id` (jeden z vlastních kalendářů, jen kvůli barvě a skrytí) mění jen pozvaný, nic jiného na řádku. Pozvaný nemusí být členem kalendáře: pull mu pošle pozvanou událost, její výjimky a řádky pozvaných s jejich skutečným `calendar_id`, v plném obsahu i když je členem s rolí Obsazeno nebo jde o soukromou událost. Samotný kalendář mu nepřijde, klient ji ukáže v `display_calendar_id`, jinak ve výchozím kalendáři. Nová pozvánka (i obnovená) pošle událost znovu (nový `seq`) a push „Pozvánka“, vždy. Událost mění pozvaný jen se zapnutým `attendees_can_edit` (jinak `attendee_read_only`), nikdy ne `private`, `attendees_can_edit` ani smazání (místo smazání odmítne). Připomínky si dává vlastní (`event_alarm` s `calendar_id` organizátora). Zrušené pozvání: pozvanému přijde jeho řádek jako smazaný, podle toho klient událost a její výjimky zahodí, připomínky smaže server. Kalendář organizátora v koši pošle pozvaným události jako smazané. Upozornění na změny dostane pozvaný, který neodmítl, vždy (bez přepínače). Seznam se jmény vrací `GET /calendars/:id/events/:eventId/attendees` členům, kteří vidí obsah, a pozvaným. Smazání účtu: pozvánky toho, kdo účet maže, skončí. Události s pozvanými v kalendářích, které s účtem zmizí, dostane každý pozvaný jako vlastní kopii (do `display_calendar_id`, jinak do prvního vlastního místního kalendáře, i s připomínkami, bez duplicity podle UID) a `calendar_removed` pro původní kalendář. Zatím chybí hledání a osobní ICS odkaz pro pozvané události.
- Upozornění na změny (`server/src/modules/calendar/notices.ts`, D-095): člen je zapíná osobním polem `notify_changes` svého řádku `calendar_member` (výchozí vypnuto). Změna události od někoho jiného (push, import i jeho vrácení) zapíše ve stejné transakci řádek do `calendar_notices` za každého člena se zapnutým upozorněním, autor ho nedostane. Má-li událost před změnou nebo po ní výskyt v příštích 24 h (série se rozvine v `cal-core`), je splatný za minutu, jinak za hodinu. Další změna téže události termín jen přiblíží. Úloha `calendar-notices` (každých 30 s) vezme u člena se splatným řádkem všechno čekající najednou a pošle jeden push typu `calendar` s počtem událostí. Přidání do kalendáře (`POST /calendars/:id/members`) upozorní vždy. Text je obecný bez názvu události i kalendáře (stejně jako přiřazení úkolu). Na Androidu kanál `calendar`. Relay (D-084) musí typ `calendar` propustit, ověřit před vydáním.
- Vazby (`server/src/modules/links/access.ts`, D-101): entita `link` v syncu bez seznamu i kalendáře (`source_type`, `source_id`, `target_type`, `target_id` z `task`, `event`, `note`, druh `converted`, `related`, `meeting_notes`). V pullu jen s modulem `links`, takže starší klienty ji nedostanou. Uživatel dostane vazbu, jen když vidí oba konce: úkol přes seznam, událost přes kalendář, ale ne jako Obsazeno, poznámku přes `noteAccess`. Kdo je vidí, vazbu smí vytvořit, smazat i obnovit, dvě poznámky spojit nejde (zmínky zůstávají v Yjs). Když někdo získá přístup k seznamu, kalendáři, kolekci nebo poznámce, vazby jejich záznamů dostanou nový `seq` a přijdou mu v dalším pullu. Při odebrání přístupu je klient zahodí spolu se záznamy, vazbu na neznámý záznam klient skryje. Úklid pošle do koše vazbu, jejíž konec byl smazán, a tombstone dojde těm, kdo vidí druhý konec. `note_task_links` zatím zůstává (D-101: časem).
- Hledání (`server/src/modules/search/routes.ts`, D-095): `GET /search?q=&modules=tasks,calendar,notes`, stejná pravidla jako hledání poznámek (bez diakritiky, slova jako začátek, `simple` + `unaccent`). Úkoly v názvu a poznámkách včetně vyřízených, události v názvu, místě a poznámkách jen s obsahem (ne Obsazeno, ne cizí soukromé), nadcházející od nejbližší, pak minulé. Klient hledá offline sám, server doplní starší události a archiv. Zatím bez indexu (sekvenční průchod jako u poznámek).
- Projekce `busy` (role Obsazeno a cizí soukromé události mimo vlastníka): jen `uid`, série, časy, pravidlo, stav a dostupnost, záznam má `busy: true` a push na něj server odmítne.
- Soukromí sérií (`server/src/modules/calendar/privacy.ts`): výjimka nese jen změněná pole, a tedy i vlastní `private` výchozí false. Rozhoduje proto série: výjimka je soukromá, když je soukromá série a výjimka `private` sama nezměnila, a jejím autorem je autor série. Stejné pravidlo platí v pullu, pushi, hledání, vazbách i importu. Člen s Upravuje cizí soukromou sérii nezmění ani jejím výjimkám a nepřidá k ní novou. O `private` rozhoduje jen autor události (u výjimky autor série) nebo vlastník kalendáře, web jinak přepínač zašedí. Změna `private` u série pošle výjimky a vazby znovu (nový `seq`). Klienty (web, Android, Apple) po přechodu záznamu na `busy` zahodí pole, která měly dřív, a `busy` převezmou jen ze stránky s vyšším nebo stejným `seq`.
- Import a soukromí: cizí soukromé události a výskyty cizích soukromých sérií import neporovná ani nezmění, jen vrátí varování `protected` (náhled tak neprozradí obsah podle shody). Role se kontroluje před čtením souboru a vrácení importu pošle do koše jen události, které importující sám vytvořil.
- Limity `cal-core` proti zahlcení (server ho volá synchronně v hlavním vlákně): RDATE a EXDATE nejvýš 2000 na sérii, sbírání skončí hned po překročení. Vlastní VTIMEZONE nejvýš 32 období s ročními pravidly, náběhy se spočítají jednou do roku 2200, v souboru nejvýš 20 000 náběhů a 64 pásem čtených podle VTIMEZONE, jinak plovoucí čas s varováním. DURATION nejvýš 100 let, přetečení dá konec rovný začátku místo pádu. `bounds` prochází konečnou sérii nejvýš 100 let, delší počítá jako nekonečnou. Zápis VTIMEZONE vypíše přechody nejvýš do roku 2034 (dál tabulky tz nesahají) a nanejvýš 50 pásem. Kdyby jádro přesto spadlo (`WebAssembly.RuntimeError`), server instanci zahodí a načte znovu (`cal-core.ts`). Bezpečnostní audit 2026-12-20 (skill `security-audit`, profil quick, mimo repo v `~/security-audit-skill/remio/run-2`).

## Datový model (náčrt, D-090)
- `calendars`: vlastník, název, barva, ikona, druh (`local`, `subscription`, `caldav`), napojení.
- `ics_feeds`: uživatel, kalendář (prázdný u osobního odkazu), podrobnost, úkoly, hash tokenu, naposledy staženo.
- `calendar_members`: uživatel, role (`busy`, `read`, `write`), barva a viditelnost pro člena, výchozí připomínky.
- `events`: kalendář, UID, `series_id`, `recurrence_id`, začátek a konec (místní čas + TZID, nebo datum), UTC sloupce, RRULE, EXDATE, RDATE, pole události, třída (`private`), původní VEVENT, HLC po polích.
- `event_alarms`: událost, uživatel, posun nebo absolutní čas, naléhavost.
- `event_attendees` (etapa 2): kalendář a událost organizátora, uživatel, odpověď, kalendář pro zobrazení, kdo pozval; `events.attendees_edit`.
- Externí napojení (etapa 2): URL, šifrované údaje, ETag nebo sync-token, poslední stažená verze každé události.

## Rozhraní (D-103)

Pravidla z kontrol návrhu, obrazovky jsou v artefaktu na stránce Kalendář.

| Oblast | Pravidlo |
| --- | --- |
| Barva kalendáře | Nikdy jediný nosič informace: popisek pro čtečku obsahuje název kalendáře, na Apple při Differentiate Without Color i ikona. V tmavém režimu se barva míchá s tmavým povrchem. |
| Popisky | Šedé (`muted`, `onSurfaceVariant`). Barvu odkazu má jen to, na co jde klepnout. Nápovědy k ovládání nejsou v rozhraní. |
| Odkaz ICS | Ukáže se jen při vytvoření nebo výměně, s Kopírovat a stavem Zkopírováno. Výměna má potvrzení se Zrušit, tlačítko Vyměnit není červené. |
| Opakovaná událost | Výchozí volba „Jen tato“ (Enter), Esc zruší. Přesunutá událost čeká na novém místě, původní místo má obrys. iPhone systémový `confirmationDialog` ze Smazat, iPad nabídka u události bez Zrušit, Mac list u okna se Zrušit, web okno. |
| Úzké sloupce | Jednořádková událost jen s názvem. Web s otevřeným detailem zúží hledání a Novou událost na ikony s popiskem a zkratkou. |
| Apple ikony | SF Symbols: `bell`, `alarm`, `mappin.and.ellipse`, `video`, `car`, `repeat`, `person.2`, `lock`, `paperclip`, `checklist`. Tabler jen u ikon kalendářů (D-067). |
| Apple velikosti | Cíle 44 pt, mřížka v textových stylech (roste s Dynamic Type), na iPadu sevření prsty mění výšku hodiny. |
| iPhone | Dnes je samostatné tlačítko vedle přepínače Agenda / Den / Měsíc. Nová událost a Kalendáře jsou listy, Kalendáře s Hotovo. |
| Mac | ⌘E Upravit, ⌘I Informace (inspektor), dvojklik popover, sdílení jako popover z panelu, nastavení jako karta Kalendář. |
| Web | Rychlý popover nové události vyrůstá od nakreslené události a má k ní šipku. Najetí myší jen barvou a jen u jemného ukazatele, spodní okraj mění délku. Soubor .ics jde pustit na celý kalendář. |
| Android | Navigace Agenda / Den / Měsíc / Kalendáře (otevře panel). Na detailu a Nové události bez navigace. Detail container transformem z řádku, zpět predictive back. Ripple bez zmenšení, kroužek úkolu s cílem 48 dp, datum a čas jako tonální tlačítka, seznam s místem pro FAB. |

## Pohyb (D-102)

Stejné tokeny jako zbytek aplikace, žádné nové: web `--ease-out` (`cubic-bezier(0.23,1,0.32,1)`) a vstupy přes `@starting-style`, Android `Motion.EaseOut` s `FAST` 120, `BASE` 200, `SLOW` 260 ms a `LocalMotionOn`, Apple `.snappy` a `accessibilityReduceMotion` (`Motion.swift`, zásady v `docs/APPLE.md`, Pohyb). Odchody jsou okamžité jako jinde v remiu.

**Bez animace (častá akce nebo klávesnice):**
- Přepnutí Den / Týden / Měsíc / Rok zkratkou (⌘1 až ⌘4) a další / předchozí týden šipkou nebo klávesou, skok na Dnes klávesou T.
- Výběr události, změna měsíce v malém měsíci, přeskočení na den z malého měsíce.
- Čára „teď“: posune se jednou za minutu bez přechodu, nepulzuje.
- Přichozí změny od ostatních (sync, SSE): událost se objeví nebo přesune hned. Jsou to data, ne efekt.
- Přichytávání na 15 minut při tažení: skok na krok, ne plynulý přechod, ať je vidět, kam událost padne.

**Pohyb, který něco vysvětluje:**

| Kde | Účel | Jak |
| --- | --- | --- |
| Přepnutí pohledu kliknutím na přepínač | zabránit skoku obsahu | jen průhlednost, 160 ms ease-out (stejně jako `.app>.main`) |
| Další / předchozí týden tlačítkem | odkud obsah přišel | mřížka vjede o 16 px ze strany posunu a prolne se, 160 ms ease-out; Dnes z daleka jen prolnutí |
| Posun týdne gestem (iPad, iPhone, Android, trackpad na Macu a webu) | prostorová souvislost | mřížka jde za prstem 1:1, po puštění pružina s rychlostí gesta (iOS `.snappy`, Android `spring(dampingRatio = 1f, stiffness = StiffnessMediumLow)`), přerušitelná; pod polovinu šířky a s malou rychlostí se vrátí |
| Tažení nové události | odezva | duch jde za kurzorem 1:1; po puštění popover 150 ms, průhlednost a `scale(.97)` s počátkem u ducha |
| Přesun a změna délky události | odezva, prostor | zvednutí: stín a `scale(1.02)` za 120 ms (iPad a Android s haptikou po podržení); po puštění dosedne na slot za 120 ms ease-out; když server nebo role změnu odmítne, vrátí se na původní místo za 200 ms (ease-in-out `cubic-bezier(0.77,0,0.175,1)`) a ukáže hlášku |
| Popover události (web) | odkud se vzal | 150 ms, průhlednost a `scale(.97)`, `transform-origin` na straně události; iPad a Mac nechávají systémový popover |
| Detail vpravo (web), panel na Foldu | stav | existující `.detail` 200 ms, `translateX(16px)`; na Foldu výměna detailu jen prolnutím 120 ms |
| Zapnutí nebo skrytí kalendáře v seznamu | co ke kalendáři patří | jeho události se prolnou, 160 ms, jen průhlednost |
| Kroužek úkolu ve vrstvě úkolů | odezva | stávající `CheckCircle` a webový pulz, ale bez zpoždění 0,7 s: splněný úkol v kalendáři zůstává přeškrtnutý, takže potvrzení je vidět i tak |
| Sdílení, import, opakovaná událost | modální okno | stávající `.dlg` 200 ms `scale(.96)`; na iOS systémový `confirmationDialog`, na Androidu výchozí bottom sheet M3 |
| Kopírovat odkaz ICS, smazání s Vrátit | odezva | stávající `CopyButton` a `.toast` |

**Omezený pohyb:** Reduce Motion na Apple a `prefers-reduced-motion` na webu ruší posuny, změny velikosti a pružiny; průhlednost zůstává. Při tažení se událost dál drží prstu nebo kurzoru, jen bez zvětšení a s okamžitým dosednutím. Android s vypnutými animacemi (`LocalMotionOn`) nehýbe ničím.

Web, základ pro komponenty kalendáře (doplní `app.css`, nic nenahrazuje):

```css
.cal-view{transition:opacity 160ms var(--ease-out),transform 160ms var(--ease-out)}
@starting-style{.cal-view{opacity:0}.cal-view[data-dir=next]{transform:translateX(16px)}.cal-view[data-dir=prev]{transform:translateX(-16px)}}
.cal-pop{transform-origin:var(--origin,left center);transition:opacity 150ms var(--ease-out),transform 150ms var(--ease-out)}
@starting-style{.cal-pop{opacity:0;transform:scale(.97)}}
.ke{transition:opacity 160ms var(--ease-out)}
.ke.hidden{opacity:0;pointer-events:none}
.ke.lift{transform:scale(1.02);box-shadow:0 8px 24px rgba(0,0,0,.16);transition:transform 120ms var(--ease-out),box-shadow 120ms var(--ease-out)}
.ke.settle{transition:transform 120ms var(--ease-out)}
.ke.revert{transition:transform 200ms cubic-bezier(0.77,0,0.175,1)}
@media (prefers-reduced-motion:reduce){
  @starting-style{.cal-view,.cal-view[data-dir]{transform:none}.cal-pop{transform:none}}
  .ke.lift{transform:none}.ke.settle,.ke.revert{transition:none}
}
```

Doplňky z kontroly webu (2026-12-19):

```css
/* najetí jen barvou a jen u jemného ukazatele; spodní okraj mění délku */
@media (hover:hover) and (pointer:fine){
  .ke:hover{background:color-mix(in srgb,var(--ec) 24%,var(--bg))}
  .ke::after{content:"";position:absolute;inset:auto 0 0;height:6px;cursor:ns-resize}
}
/* Kopírovat: ikona a text se prolnou přes krátké rozmazání, po 1,5 s zpět */
.copy-label{transition:opacity 200ms ease,filter 200ms ease}
.copy-label.swapping{opacity:.6;filter:blur(2px)}
@media (prefers-reduced-motion:reduce){.copy-label{transition:opacity 200ms ease}.copy-label.swapping{filter:none}}
```

- Detail vpravo vjede jen při prvním otevření (`@starting-style` na `.detail`). Při přepínání mezi událostmi se vymění jen obsah, bez animace.
- Rychlý popover nové události má `--origin` na straně ducha (`right center`, když stojí vlevo od něj) a šipku k němu.
- Okno opakované události: Enter = „Jen tato“, Esc = Zrušit, žádná riziková volba předem vybraná. Přesunutá událost čeká na novém místě a původní místo ukazuje čárkovaný obrys; Zrušit ji vrátí přes `.ke.revert`.
- Vyměnit odkaz ICS má na webu stejné potvrzení jako na iPadu. Starý odkaz se ve sdílení už neukazuje, nový jen hned po výměně.
- Užší sloupce (otevřený detail): jednořádková událost ukáže jen název, hledání a Nová událost v liště se zúží na ikony s popiskem a zkratkou.
- Popisky pod řádky jsou šedé, barvu odkazu má jen to, na co jde kliknout.

Doplňky z kontroly Androidu (2026-12-19):

- Detail z agendy nebo dne: container transform z řádku do celé obrazovky (`Motion.BASE` 200 ms, `Motion.EaseOut`), zpět do stejného řádku. Bez animací (`LocalMotionOn`) jen výměna obrazovky.
- Predictive back (Android 14+) na detailu a Nové události: při gestu se obrazovka zmenší na 90 %, zaoblí rohy 28 dp a posune ke straně gesta, pod ní je vidět agenda; po puštění se zavře, při návratu prstu se vrátí. Nová událost se změnami se po gestu zeptá, jestli změny zahodit.
- Na detailu a Nové události se spodní navigace skryje. Čtvrtá položka navigace je Kalendáře (otevře panel), Nastavení kalendáře je v panelu.
- Odezva na stisk je ripple, bez zmenšení. Extended FAB se při rolování dolů zúží na ikonu, seznam má dole místo pro FAB.
- Kroužek úkolu má cíl 48 dp, i když kreslený kruh je menší.

`data-dir` nastaví jen klik na šipku. Zkratka a Dnes ho nenastaví, takže zůstane jen prolnutí, nebo nic, když pohled vykreslí bez přechodu. Přesun při tažení jde přes `transform` na samotné události, ne přes `top`: `top` se nastaví až po dosednutí.

Ověřit naživo: pružinu posunu týdne na skutečném iPadu a telefonu (práh a rychlost), dosednutí 120 ms při pomalém přehrání (2× až 5×) a jestli prolnutí skrytého kalendáře v hustém týdnu neruší.

## Rizika
- RRULE, výjimky a pásma ve třech jazycích: sdílené testovací vektory jako u syncu.
- 64 lokálních notifikací na iOS sdílených s úkoly.
- Cizí údaje na serveru a SSRF u odběru ICS.
- `cal-core` běží na serveru synchronně v hlavním vlákně: limity výš drží jeden soubor kolem 200 ms, bezpečnější by byl worker s časovým limitem.
- Třícestné slučování s CalDAV servery, které neposílají LAST-MODIFIED.
