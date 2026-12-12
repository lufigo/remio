# remio – Apple (iPad, iPhone, později Mac)

Klient v `apple/` (D-066 až D-071). Obrazovky jsou v designovém artefaktu (iPad a iPhone, D-040, D-065), chování sjednocené s webem v [DESIGN.md](DESIGN.md). Stav: 2026-12-12 hotové kroky 1 až 7 (kostra, server `DELETE /me`, přihlášení, sync, UI, připomínky, sdílení, chytré zadání, přílohy, koš, hledání, nastavení a smazání účtu, klávesové zkratky, přesouvání úkolů a přístupnost), z kroku 8 ikona, texty, štítky, poznámky pro review a screenshoty ([APP-STORE.md](APP-STORE.md)); chybí podpis a TestFlight.

## Stack (D-066)
- Jeden `.xcodeproj` se synchronizovanými složkami, jeden multiplatformní SwiftUI target. Minimum iOS a iPadOS 18, Mac (macOS 15, nativně) se později zapne jako další destinace.
- `RemioCore` (lokální Swift package): model, GRDB, sync (HLC, UUIDv7, fractional index, pull/push, SSE), API nad `URLSession`, opakování. Testy Swift Testing bez simulátoru, testovací vektory převzaté ze serveru, webu a Androidu.
- Aplikace: SwiftUI, `@Observable`, Swift 6 se striktní souběžností. Jediná cizí závislost GRDB.
- Přihlášení (D-075): nativní formulář e-mail a heslo, tlačítko „Přihlásit přes …“ přes `ASWebAuthenticationSession` s PKCE (D-017), „Vytvořit účet“, vše podle `/auth/config`. Adresu serveru zadá uživatel, není předvyplněná (D-074), jen HTTPS (D-022).
- Ikony: SF Symbols v rozhraní, Tabler u ikon seznamů a kolekcí (D-067).
- Identifikátory: bundle `cz.remio.app`, App Group `group.cz.remio`, účet Apple Developer na organizaci.

## Předtím (D-073)
- Hotovo: server, web a Android mají místní účty (D-075).
- Hotovo: artefakt má Apple obrazovky přihlášení, registrace, chyby přihlášení, oprávnění (notifikace, naléhavé s textem pro iOS 18 až 25), účtu se smazáním, koše, hledání, prázdných stavů a stavu synchronizace pro iPad i iPhone (schváleno 2026-12-11).

## Stav a postup
- Pořadí dohodnuté 2026-12-11: krok 1 a k němu hned přihlášení z kroku 3, pak sync (pull/push, SSE), pak UI kroku 4. Server `DELETE /me` (krok 2) nejpozději před krokem 6.
- Hotovo: `RemioCore` (HLC, UUIDv7, fractional index, `Rec` s HLC po polích, schéma GRDB `records`, `outbox`, `meta`, API klient se single-flight refresh, tokeny v Keychainu, PKCE), aplikace se zadáním serveru, přihlášením heslem, registrací, zapomenutým heslem, opětovným odesláním potvrzení, tlačítkem OIDC a zatím jednoduchou obrazovkou účtu s odhlášením. Čeština a angličtina v `Localizable.xcstrings`, `PrivacyInfo.xcprivacy`.
- Sync (krok 3): `SyncEngine` v `RemioCore` je převod `SyncRepo` z Androidu se stejnými testy (merge po polích, koš, `list_removed` podle `seq`, `410 cursor_expired` s plným resyncem, zamítnutá změna vrátí lokální úpravu resynchronizací, duplicitní `completion` se zahodí, hodiny HLC se ukládají a po restartu nejdou zpět). Stránka pullu i lokální úprava se zapisují v jedné transakci GRDB. SSE (`GET /sync/events`) běží jen s aplikací v popředí, na pozadí přijde tichý push v kroku 5. Obrazovka účtu zatím ukazuje stav syncu, počty seznamů a úkolů a tlačítko Synchronizovat.
- Ověřeno v simulátoru (iPhone) proti serveru v dockeru: nalezení serveru, chybné heslo, přihlášení, relace přežije restart, pull a živá aktualizace přes SSE po změně z jiného zařízení (nový úkol i smazání do koše). Neověřeno: tlačítko OIDC (redirect `cz.remio.app:/oauth`), registrace v aplikaci, rozložení na iPadu.
- UI (krok 4): `NavigationSplitView` se třemi sloupci (panel s dlaždicemi chytrých seznamů a Moje seznamy, úkoly, detail), na iPhonu se složí do zásobníku domov → seznam → detail. Logika je v `RemioCore/Model` (`Library` z lokálních záznamů, chytré seznamy podle webu, `Edits` pro nový úkol a seznam, splnění včetně opakovaných úkolů s `completion`, mazání do koše i s podúkoly a obnova). Opakování je převod `recurrence.ts` se stejnými testovacími případy. Smazání úkolu i seznamu bez potvrzení s lištou Vrátit (8 s). Detail umí název, poznámky, datum, čas, naléhavé, označení a prioritu; opakování a předběžná připomínka jsou zatím jen ke čtení, změnu seznamu server nepovoluje (úkol nejde přesunout změnou `list_id`). Značky, podúkoly v detailu, chytré zadání, hledání a koš přijdou v kroku 6, klávesové zkratky a drag & drop v kroku 7.
- Ověřeno na iPhonu v simulátoru proti serveru v dockeru: domovská obrazovka s daty ze syncu, seznam, splnění (oddíl Vyřízené), smazání tažením a Vrátit, detail a zapnutí data, vše doputovalo na server. Neověřeno: rozložení na iPadu (přístup k simulátoru iPadu zatím nepotvrzený), založení úkolu a seznamu psaním (simulátor blokoval vložení textu), tmavý režim.
- Připomínky (krok 5): plán v `RemioCore` (`Reminders.plan`, stejná pravidla jako Android `planReminders`: floating čas čtený v aktuálním pásmu, celodenní v 9:00, předběžná připomínka, cizí a přiřazené jinému se nepřipomínají, okno 14 dní) a `Reminders.fit`, které drží limit 64 notifikací (naléhavá bez AlarmKitu stojí 6 míst). `ReminderScheduler` v aplikaci mění jen to, co se liší od čekajících notifikací. Přeplánuje se po každé změně záznamů, po návratu do popředí a po změně pásma nebo času. Naléhavé: na iOS 26.1+ AlarmKit (pokud uživatel povolí), jinak time-sensitive notifikace a 5 opakování po 2 minutách (D-070). Zvonící naléhavá zůstává v plánu 11 minut, takže opakování přežijí přeplánování, a skončí splněním, odložením nebo otevřením. Akce Hotovo a Odložit o 10 min fungují i s aplikací na pozadí. Tichý push (`content-available`) a `BGAppRefreshTask` (`cz.remio.app.refresh`) spustí pull a přeplánování; token APNs jde na `PUT /me/devices/{id}/push-token`. Odhlášení smaže všechny připomínky, vypršení relace je nechá.
- Konfigurace: `apple/Config/Remio-Info.plist` (režimy na pozadí, BG úloha, text pro AlarmKit, přeložený v `InfoPlist.xcstrings`) a `apple/Config/Remio.entitlements` (`aps-environment`, time-sensitive). Build pro zařízení potřebuje tým s capability Push Notifications a Time Sensitive Notifications; server potřebuje `APNS_*` s `APNS_BUNDLE_ID=cz.remio.app`.
- Ověřeno v simulátoru (iPhone, iOS 27): po syncu se zeptá na oznámení, naléhavá připomínka přijde jako „Neodkladné“ ve správný čas, opakování po 2 minutách přežijí přeplánování a splnění úkolu v aplikaci zbylá opakování zruší. Neověřeno: tlačítka Hotovo a Odložit na oznámení (simulátor je nezobrazil), AlarmKit (simulátor oprávnění hned zamítl), tichý push (`simctl push` ho neumí), sync na pozadí, chování na zařízení.
- Krok 6: chytré zadání je převod `web/src/lib/smart.ts` (`SmartEntry` v `RemioCore`, stejné testovací případy jako web) s náhledem pod polem nového úkolu (datum, čas, opakování, priorita, značky). Sdílení seznamu (členové, hledání lidí na serveru od 2 znaků, přidání a odebrání vlastníkem, odchod člena), přiřazení úkolu členovi, značky v detailu i v řádku úkolu, podúkoly v detailu, přílohy (fotka z knihovny nebo soubor, náhled přes Quick Look, uložené v `Application Support/remio/files`, nahrání po syncu, záznam se smaže, když server soubor odmítne). Koš Nedávno smazané s obnovou (seznam i úkol, u úkolu i jeho podúkoly), hledání přes všechny úkoly bez ohledu na diakritiku a velikost písmen (na iPhonu výsledky nahradí domovskou obrazovku). Nastavení v účtu (jméno, čas celodenních připomínek, upozornění na přiřazené, změna nebo nastavení hesla), odkaz na zásady soukromí a smazání účtu s heslem (`DELETE /me`), po kterém se smažou lokální data i soubory.
- Ověřeno na iPhonu v simulátoru proti serveru v dockeru: sdílení (nový člen dorazí syncem, role a jména), přiřazení a odebrání značky (zapsáno na serveru), nahrání fotky (stav `uploaded`), smazání úkolu s Vrátit a obnova z koše, hledání „syr“ najde „Sýr“ a otevře detail, uložení nastavení na server. Neověřeno: chytré zadání psaním (simulátor blokuje vkládání do pole, logika je pokrytá testy), přidání člena hledáním v aplikaci (přidaný přes API), smazání účtu z aplikace (server pokrývají testy), náhled a stažení přílohy z jiného zařízení, iPad. Barvy značek zatím nejdou měnit, ikony seznamů z Tableru (D-067) chybí.
- Krok 7: menu a zkratky iPadu v `Tasks/Commands.swift` (`RemioCommands`, akce posílá okno přes `focusedSceneValue`): ⌘N nový úkol (kurzor do řádku nového úkolu), ⇧⌘N nový seznam, ⌘1 až ⌘5 chytré seznamy, ⌘F hledání, ⌘R synchronizace, ⌘↩ splnit, ⌥⌘↑ a ⌥⌘↓ posunout, ⌘⌫ smazat vybraný úkol. Pořadí úkolů v seznamu mění tažení (`onMove`, jen otevřené úkoly jednoho seznamu, chytré seznamy řadí podle data) a položky Posunout nahoru a dolů v kontextové nabídce i akcích VoiceOveru; nová pozice je jeden zlomkový klíč mezi sousedy (`Reorder` v `RemioCore` s testy, jako `store.move` na webu), ostatní úkoly se nepřepisují. Soubor nebo obrázek přetažený na detail úkolu se nahraje jako příloha. Přístupnost: dlaždice a ikony seznamů rostou s Dynamic Type (`@ScaledMetric`, při velkém písmu jedna dlaždice na řádek), barvy seznamů mají v VoiceOveru jména, animace respektují Reduce Motion, nové texty mají český překlad. Pořadí seznamů v panelu zatím nejde měnit (server dovolí jen pořadí vlastního členství, `list_member.position`).
- Ověřeno na iPadu Air 11" v simulátoru (iOS 27) proti serveru v dockeru: přihlášení, tři sloupce na šířku, živý příchod úkolů přes SSE, Posunout nahoru z kontextové nabídky (nová pozice `a3V` mezi sousedy na serveru, Posunout dolů u posledního zašedlé), tmavý režim ve všech sloupcích, české texty v nabídce. Neověřeno: samotné tažení prstem (simulované dotyky tažení nespustí, jen kontextovou nabídku), klávesové zkratky (nástroj simulátoru neumí ⌘ s českou klávesnicí), přetažení souboru na detail, VoiceOver a Dynamic Type naživo.
- Krok 8: ikona stejná jako na Androidu (`apple/Tools/appicon.py`, světlá, tmavá a tónovaná), texty obchodu česky a anglicky v `apple/fastlane/metadata`, návrh štítků soukromí („Data Not Collected“), přístupnosti a věku, poznámky pro App Review a postup buildu a TestFlightu v [APP-STORE.md](APP-STORE.md). Release archiv bez podpisu prošel (ikona, privacy manifest včetně GRDB, `ITSAppUsesNonExemptEncryption = NO`, HTTP pro localhost jen v Debug). Screenshoty iPhonu 6,9" a iPadu 13" česky i anglicky v `apple/fastlane/screenshots` (`apple/Tools/screenshots.py`). Při jejich focení opravený chybějící titulek běžného seznamu na iPhonu (podmíněná položka toolbaru ho skryla, podmínka je teď uvnitř `ToolbarItem`). Chybí: podpis týmem a upload, ověření na zařízení.
- Opakování v detailu (2026-12-12): stejné volby jako web (`Repeat.svelte`): Nikdy, každý den, týden, 2 týdny, měsíc, rok a Vlastní (interval, jednotka, dny v týdnu, den v měsíci), další výskyt podle rozvrhu nebo od splnění, konec nikdy, ke dni nebo po počtu. Opakování bez data dostane dnešek. Logika v `RemioCore` (`RepeatRule.preset`, `from`, `Edits.setRepeat`) s testy. Ověřeno na iPadu v simulátoru: každé 2 týdny v pondělí a pátek s koncem po 5 výskytech doputovalo na server.
- HTTP jen na `localhost`, `127.0.0.1` a `::1` a jen v Debug buildu (kvůli lokálnímu serveru), jinak jen HTTPS (D-022).
- Příkazy: testy `cd apple/RemioCore && swift test`, build `xcodebuild -project apple/Remio.xcodeproj -scheme Remio -destination 'generic/platform=iOS Simulator' build`.
- Simulátor: psaní textu nástrojem může narazit na dotaz „Allow Paste“, obchází se `xcrun simctl pbcopy <udid>` a vložením přes dlouhý stisk pole.

## Etapa 1 (D-071, rozšířeno D-073)
1. Kostra: projekt, `RemioCore`, schéma GRDB, HLC, UUIDv7, fractional index s testy.
2. Server: `DELETE /me` (hotovo 2026-12-11) s předáním sdílených seznamů a kolekcí nejdéle připojenému členovi (D-069), stránky `/privacy` a `/support`.
3. Přihlášení (e-mail a heslo nebo tlačítko OIDC), registrace, sync pull/push, SSE.
4. UI iPad-first: sidebar, chytré seznamy, seznamy, úkoly, detail. iPhone kompaktně.
5. Připomínky (floating time, okno nejbližších kvůli limitu 64), naléhavé (AlarmKit na 26+, jinak 5 opakování po 2 minutách, D-070), tichý push APNs, sync na pozadí.
6. Sdílení a přiřazování, chytré zadání (port `web/src/lib/smart.ts` s testy), přílohy, koš, hledání, nastavení, smazání účtu.
7. Klávesové zkratky a drag & drop na iPadu, přístupnost (tmavý režim, Dynamic Type, VoiceOver, Reduce Motion), čeština a angličtina (String Catalog).
8. Příprava na App Store: ikona, privacy manifest, štítky soukromí a přístupnosti, poznámky pro review s demo účtem, TestFlight. Podklady a postup v [APP-STORE.md](APP-STORE.md).

Po každém kroku commit v `main` a kontrola s majitelem. Etapa 2 jsou poznámky (D-065) přes `yrs-bridge` pro Swift, potom Mac.

## Etapa 2: poznámky (D-065, D-076)
Rozsah jako Android (D-064, soupis v [ANDROID-NOTES.md](ANDROID-NOTES.md)), vzhled podle artefaktu (stránky iPad a iPhone). Přepínač Úkoly a Poznámky zůstane skrytý, dokud poznámky nebudou použitelné.

Stav 2026-12-12: krok 1 hotový. Most je v `yrs-bridge/`, `apple/Tools/build-yrs.sh` z něj staví statický XCFramework (iOS arm64, simulátor arm64 a x86_64, macOS arm64) a Swift vazby, `YrsBridgeTests` čtou vektor z webu, ověřují konvergenci a UTF-16 offsety (stejné jako `NSString`). Aplikace se s mostem sestaví pro simulátor i zařízení. Server vrací ve `/notes/tree` u poznámek `preview` (160 znaků) a `edited_at`; uložení dokumentu nepošle `notesChanged`, takže náhled se obnoví až s dalším načtením stromu (otevřenou poznámku si klient přepíše sám).
1. Základ: `yrs-bridge` v kořeni repa (sdílený s Androidem), XCFramework a Swift vazby skriptem, testy čtení vektorů z webu v `RemioCore`. Server vrací ve stromu náhled textu a čas změny.
2. Strom a koš přes REST: kolekce, složky, poznámky, role, menu (přejmenovat, ikona a barva, duplikovat, přesunout, smazat s Vrátit), offline kopie v GRDB.
3. Klient Hocuspocus nad `URLSessionWebSocketTask` (token v hlavičce), stav Yjs v GRDB, psaní offline.
4. Editor: jeden `UITextView` s TextKit 2, převod mezi `XmlFragment` a textem s atributy a zpět po malých změnách, všech 14 typů bloků, lišta nad klávesnicí, styly (Aa). Testy mapování proti vektorům.
5. Vlastnosti, soubory a obrázky, odkazy a zmínky, přítomnost a kurzory.
6. Úkol z textu, historie, komentáře, šablony, sdílení a veřejné odkazy, hledání přes oba moduly, import a export.

## App Store (D-068, D-074)
- Placená aplikace (jednorázová cena, bez nákupů v aplikaci), Universal Purchase pro iPhone, iPad a později Mac, Family Sharing. Popis jasně řekne, že je potřeba vlastní server remio, a odkáže na návod.
- Předtím TestFlight. Upload ručně z Xcode, vydání spouští jen majitel.
- Review dostane místní demo účet (D-075) na ostrém serveru a adresu serveru v poznámkách.
- Smazání účtu v aplikaci (5.1.1(v)), privacy policy a support URL ze serveru, štítek soukromí „Data Not Collected“ (data jsou na serveru uživatele). `ITSAppUsesNonExemptEncryption = NO`.
- Podmínky užití (otevřená registrace) vedle `/privacy` a `/support`.
- Oprávnění žádat až v kontextu (notifikace při první připomínce, AlarmKit při prvním naléhavém úkolu) s vysvětlujícím textem.

## Před začátkem potřebuje majitel
- Pro OIDC přihlášení v PocketID povolit redirect aplikace `cz.remio.app:/oauth`.
- V Apple Developer založit App ID `cz.remio.app` s Push Notifications, Time Sensitive Notifications a App Group `group.cz.remio`. APNs klíč `.p8` na server (`docs/OPERATIONS.md`), hotovo na weby-de 2026-12-12.
- Demo účet pro App Review, před každým odesláním zkontrolovat, že existuje a má ukázková data (recenzent může zkusit smazání účtu).
- V App Store Connect rezervovat název aplikace, podepsat Paid Applications Agreement, vyplnit daně a banku, zvolit cenu.

## Nesrovnalosti v návrhu (artefakt, ke srovnání při dokreslování)
- Domovská obrazovka iPhonu nemá chytrý seznam Naléhavé ani Značky, iPad sidebar je má.
- Přepínač Úkoly a Poznámky je v návrhu iPadu i iPhonu (iPad i jako otevřený artboard `IpadPrepinac`), poznámky ale přijdou v etapě 2: v první verzi skrytý.
- Text „Naléhavá připomínka zazní jako alarm i při tichém režimu, dokud ji nepotvrdíš“ platí jen pro iOS 26+ (AlarmKit); obrazovka `IphoneOpravneniAlarm` má i text pro iOS 18 až 25 (D-070).
- Detail na iPhonu nemá řádky Předběžná připomínka, Značky, Podúkoly a Přílohy, které iPad má.

## Po první verzi
Widgety, App Intents, share extension (D-038), zrcadlení do kalendáře přes EventKit (jako D-050).
