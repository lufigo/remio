# remio – Android

Klient v `remio-android/` (D-047 až D-049): `core` (sync, síť, Room, logika s testy na JVM) a `app` (Hilt, AppAuth, Compose). Obrazovky jsou v designovém artefaktu, chování sjednocené s webem v [DESIGN.md](DESIGN.md).

## Vývoj
- Build a testy: `cd remio-android && JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" ./gradlew :core:testDebugUnitTest :app:testDebugUnitTest :app:lintDebug :app:assembleDebug`. Cestu k SDK drží `local.properties` (není v repu).
- Přihlášení vyžaduje v PocketID povolený redirect `cz.remio.android:/oauth`. Server se zadává v aplikaci a musí být HTTPS.
- Verze `compileSdk 37`, `minSdk 31`, AGP 9.3.1, Gradle 9.5.0. Kontrolní součet `gradle-wrapper.jar` je v `gradle/wrapper/gradle-wrapper.jar.sha256` a CI ho ověřuje.

## Kalendář zařízení (D-050)
`calendar/CalendarSync.kt` zrcadlí úkoly s datem do Calendar Provideru (účet `remio` typu `LOCAL`, kalendář na seznam), pravidla převodu jsou v `core/.../CalendarMapping.kt` s testy na JVM. Každá událost nese id úkolu (`_SYNC_ID`) a otisk toho, co jsme zapsali (`SYNC_DATA1`). Jiný otisk znamená úpravu v kalendáři.
- Jen událost se změnila: úprava jde do úkolu. Změnil se i úkol: vyhrává úkol.
- Úkol se zobrazí, jen když má datum a patří tobě (řešitel, jinak tvůrce, D-023).
- Událost přesunutá do kalendáře jiného seznamu se vrátí zpět, nesmaže úkol. Když zmizí všechny události kalendáře najednou (3 a víc), bere se to jako vymazání systémem a události se založí znovu.
- Zapnutí je v Nastavení, vypnutí odstraní kalendáře ze zařízení, úkoly zůstanou.
- Neověřeno na zařízení, jen sestavením, lintem a testy převodu.

## Vydání (čeká na souhlas majitele)
Workflow `.github/workflows/release.yml` (D-051) má tři tagy. `vX.Y.Z` vydá server i Android (testy obou, jedno schválení v `release`, image serveru a podepsané APK a AAB, jeden GitHub Release). Release vznikne jako **koncept** (`--draft`): majitel v něm napíše poznámky a klikne na Publish, soubory zůstanou přiložené. `android-vX.Y.Z` vydá jen aplikaci (Release s APK a AAB, bez image), `server-vX.Y.Z` jen server (image a Release bez souborů). Použij `v…`, když se mění sdílené API nebo obojí, jinak tag té části, která se změnila. Release (koncept, publikuje majitel) obsahuje `remio-X.Y.Z.apk`, `remio-X.Y.Z.aab` a `SHA256SUMS`. AAB se do Google Play nahrává ručně v Play Console (D-049).

- **Tag nikdy nevytvářej bez výslovného souhlasu majitele.**
- `versionName` je z tagu, `versionCode` je `X*10000 + Y*100 + Z`, takže roste s verzí.
- **Podpisový klíč** (D-049, vlastní klíč pro Play App Signing): vytvoří majitel, nikdy ne v repu. Příklad: `keytool -genkeypair -v -keystore remio.jks -alias remio -keyalg RSA -keysize 4096 -validity 10000`. Zálohuj ho mimo repo, ztráta klíče znamená novou aplikaci v Play.
- **Environment `release`** (Settings, Environments): schvalovatel je majitel, v „Deployment branches and tags“ jen tagy `v*`, `server-v*` a `android-v*` (všechny typu Tag, ne Branch). `gate` i job `android` čekají na schválení současně, takže se schvaluje jedním kliknutím. Secrets patří do `release`: `ANDROID_KEYSTORE_BASE64` (`base64 -i remio.jks`), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` a `ANDROID_GOOGLE_SERVICES_JSON` (celý obsah `google-services.json`).
- Ruleset `Release tags` musí pokrývat `v*`, `android-v*` i `server-v*` (jen v UI GitHubu).
- Selže-li jedna platforma, v Actions „Re-run failed jobs“: publikace Release pak naváže.
- Bez klíče v prostředí (`REMIO_KEYSTORE_FILE`) se vytvoří nepodepsaný build, vhodný pro kontrolu.

## Zkoušení v emulátoru
- Emulátor `Medium_Phone_API_37.0` (Android 17, arm64) se mi podařilo spustit až po `emulator -avd Medium_Phone_API_37.0 -wipe-data -gpu swiftshader_indirect`. Starý stav emulátoru neuměl spouštět žádné aplikace (`am start` vracel „Activity class does not exist“).
- Když zůstane uživatel `RUNNING_LOCKED` (`adb shell am get-started-user-state 0`), nejde aplikaci spustit. Bez mazání vlastního emulátoru pomůže kopie `config.ini` a `.ini` do dočasné složky a spuštění s `ANDROID_AVD_HOME`. Rozměry Foldu: `adb shell wm density 320` a `wm size 1860x1300` (na šířku) nebo `1300x1860` (na výšku), po zkoušce `reset`.
- Při zátěži hostitele (Gradle, kompilace) má emulátor CPU pressure kolem 100 % a aplikace dostane ANR „isn't responding“, to není chyba aplikace. Před testem nechat doběhnout buildy.
- Přihlášení přes PocketID v emulátoru nejde projít bez přihlašovacích údajů. Zbytek (login výměna kódu, sync, seznamy, detail) se ověřil proti `tools/mock-server.mjs` s dočasným hákem, který není v repu.
- Pád po návratu z PocketID jsem takto nereprodukoval. Aplikace nově ukládá stopu posledního pádu a při dalším spuštění ji ukáže ke zkopírování.

## Známá omezení
- Minifikace R8 je vypnutá, dokud se aplikace neověří na zařízení (serializace a Room používají reflexi).
- Ikona aplikace je zástupná (bílá fajfka na modré), do Play je potřeba adaptivní ikona.
- FCM: projekt Firebase `remio-f5567`, klient registruje token na serveru (`PUT /me/devices/{id}/push-token`), tichý push spustí sync. Soubor `remio-android/app/google-services.json` není v repu (`.gitignore`), bez něj se sestaví aplikace bez pushe. Pro release přidej secret `ANDROID_GOOGLE_SERVICES_JSON` (celý obsah souboru). Na serveru je klíč servisního účtu v `/opt/remio/secrets/fcm.json`.
- Ikony seznamů jsou celá sada Tabler (D-046) z `app/src/main/assets/tabler.tsv` (5 525 ikon, ~1,5 MB, v APK asi 360 kB). Soubor se generuje `node tools/gen-tabler.mjs <rozbalený @tabler/icons>` (balíček je MIT, licence je vedle v `TABLER-LICENSE.txt`). Název ikony je stejný jako na webu a ostatní klienti ho čtou ze stejného pole `icon`. Hledání v pickeru funguje podle anglických názvů a štítků.
- Bez pushe (build bez `google-services.json`, odepřený token) drží data čerstvá `SyncWorker` (WorkManager, nejčastěji po 15 minutách a v Doze řidčeji, jen s připojením). Připomínky vzniklé změnou na jiném zařízení tedy mohou přijít s tímto zpožděním.
- Aplikace ani alarmy nebyly ověřeny na zařízení, jen sestavením, lintem a testy.

## Poznámky: Yjs na Androidu (D-064)
- **Spike 2026-12-09:** `y-crdt/ykt` je opuštěný (2023, jen `Text`), `y-uniffi` je zaměřený na Swift a nemá `XmlFragment`. Proto vlastní tenký crate `remio-android/yrs-bridge` nad `yrs` 0.28 s UniFFI 0.33.
- **API:** `YrsDoc` (`apply_update`, `encode_state_vector`, `encode_diff`, `encode_state`, `observe_updates`), čtení `fragment_json` a `map_json`, úpravy `insert_element`, `insert_text_node`, `text_insert`, `text_remove`, `remove_children`, `set_attribute`, `map_set`. Uzly se adresují cestou indexů od kořene. Hodnoty značek a atributů jsou JSON (`bold` je `{}`, `level` je `2`), ne řetězce, jinak je Yjs na webu přečte rozbitě.
- **Ověřeno:** `cargo test` (dokument zapsaný skutečným Yjs se přečte, lokální úpravy konvergují na druhém dokumentu, špatná cesta a špatný update jsou chyby) a ručně opačný směr: dokument upravený v Rustu přečte Yjs správně (`tools/check-rust-to-yjs.mjs`). Vektory generuje `tools/gen-vectors.mjs` v dockeru.
- **Build:** `cargo ndk -t arm64-v8a -t x86_64 -o target/jniLibs build --release --lib` s `ANDROID_NDK_HOME` na NDK 27.2.12479018, výsledek asi 1,6 MB na architekturu. Kotlin vazby: `cargo run --bin uniffi-bindgen generate --library target/debug/libyrs_bridge.dylib --language kotlin --out-dir target/kt` (JNA).
- **Gradle (hotovo):** `core/build.gradle.kts` má úlohy `yrsHostLib` (hostitelská knihovna pro JVM testy), `yrsAndroidLibs` (cargo-ndk, `arm64-v8a` a `x86_64`) a `yrsKotlin` (vazby z `uniffi-bindgen` do `build/generated`). Knihovny jdou do APK, vazby používají JNA (`jna` jako aar v aplikaci a jar v testech). `YrsBridgeTest` v `core` ověřuje čtení dokumentu z Yjs, listener, konvergenci a chyby. Aplikace má `abiFilters` jen pro tyto dvě architektury. Build teď vyžaduje Rust, `cargo-ndk` a NDK 27.2.12479018 (cesty se hledají v `/opt/homebrew/opt/rustup/bin` a `~/.cargo/bin`).
- **Release workflow:** do `test-android` a `android` přibyl krok, který doinstaluje targety Rustu, `cargo-ndk` 4.1.2 a NDK. Nebylo to ve skutečném běhu ověřeno, workflow nikdy neběžel.
- **Klient Hocuspocus (hotovo, JVM):** `core/.../notes/Hocuspocus.kt` (`HocuspocusSession`: rámce lib0, sync step 1 a 2, update, SyncStatus pro stav „Ukládám“, Ping a Pong, odmítnutí přístupu; vzdálené updaty se nevrací zpět) a `NoteSocket.kt` (OkHttp WebSocket s tokenem z hlavičky `Authorization`, obnova spojení s rostoucí pauzou, bez opakování při 403 a 404). Přítomnost (awareness) se zatím čte a ignoruje.
- **Ověření protokolu:** `HocuspocusTest` (kódování, handshake proti simulovanému serveru, skutečný WebSocket přes MockWebServer) a `HocuspocusLiveTest` proti skutečnému Hocuspocus 4: `tools/hocuspocus-dev-server.mjs` v dockeru a `REMIO_HOCUS_DEV=http://localhost:1234`, editace z Kotlinu dorazila na server a byla potvrzena. Nezkoušeno proti serveru remio s přihlášením, SSE ani na emulátoru.
- **Editor v Compose (prototyp, krok 1):** `core/.../notes/NoteModel.kt` čte fragment `default` do stromu (`XEl`, `XText`, `Run` se značkami), `NoteOps.kt` mění dokument podle schématu webu: text (jedna souvislá úprava se převede na `text_insert` a `text_remove`), Enter (rozdělí blok i s formátováním konce, v seznamu a úkolech vytvoří novou položku, prázdná poslední položka seznam ukončí, nadpis na konci dá odstavec), Backspace na začátku (spojí s předchozím blokem) a zaškrtnutí úkolu. Úpravy dotýkající se atomů (odkaz na poznámku, zmínka, `taskRef`, emoji) se odmítnou. `app/.../ui/NoteEditor.kt` kreslí všech 14 typů bloků a text edituje v `BasicTextField` na blok, `NotesProto.kt` je dočasný vstup (Nastavení, Poznámky (prototyp)) s plochým seznamem poznámek. Rozdíl od webu: značky se zatím jen zobrazují, nejdou zapínat.
- **Ověřeno na emulátoru (Android 17, arm64) proti `tools/notes-mock-server.mjs`:** poznámka se zobrazí, psaní a Enter dorazí na skutečný Hocuspocus, po restartu serveru se aplikace sama připojila a dosynchronizovala své změny a změna z druhého klienta se objevila živě. Našel jsem a opravil chybu, kdy se při rychlém psaní ztrácel znak a kurzor uvázl (pole se přepisovalo zpožděným efektem místo při kompozici). Nezkoušeno: skutečný server remio s přihlášením, Backspace ze softwarové klávesnice na začátku bloku (klávesu `Backspace` zachytí hardwarová klávesnice, Gboard ji na začátku bloku možná neposílá), skládací rozložení, tmavý režim.
- **Offsety textu:** Yrs počítá výchozí offsety v bajtech, `YrsDoc` je nastavuje na UTF-16 jako Yjs a Kotlin (test s `č` a emoji).
- **Známý problém, ne z poznámek:** po prvním startu na emulátoru bez Play služeb aplikace spadla v `Push.currentToken` (`FCM Registration failed`, `Push.kt:31`, výjimka z `Tasks.getResult` na hlavním vlákně). Na zařízení bez FCM (např. GrapheneOS) to může padat také, stojí za samostatnou opravu.
- **Zatím chybí v kroku 1:** zapínání značek, awareness (přítomnost), ukládání stavu do Room (offline), obrázky a soubory, vložení webu.

### Poznámky na Androidu: kroky 2 až 5 (D-064)
- **Krok 2, strom:** `NotesApi` (REST pod `/api/v1/notes`), `NotesStore` (strom, koš, chyby, po každém zápisu znovu načte), `NoteTree`. Obrazovka Poznámky v Nastavení: kolekce, složky, poznámky, menu u řádku (nová, přejmenovat, přesunout, duplikovat, šablona, sdílet, exportovat, smazat s Vrátit), koš. Přesouvání je dialog „Přesunout do…“, ne tažení.
- **Krok 3, čtení a psaní:** titulek (600 ms debounce), panel vlastností s typovanými editory (text, číslo, datum, zaškrtnutí, výběr, více voleb, URL, uživatel, poznámka), výchozí hodnoty u nové poznámky. Prázdná poznámka dostane jeden odstavec, jinak by se nedalo psát.
- **Krok 4, soubory a lidé:** obrázky a přílohy (limit 25 MB), vložení odkazu na poznámku a zmínky, odkazy a zpětné odkazy, přítomnost (awareness, srdeční tep po 15 s).
- **Krok 5, ostatní:** úkol z řádku, historie verzí, komentáře (nové jsou bez ukotvení), sdílení lidem, veřejné odkazy s heslem a platností (odkaz se ukáže jen jednou), hledání, export a import Markdownu, správa vlastností.
- **Ověřeno na emulátoru proti skutečnému serveru v dockeru:** vznik kolekce a poznámky, psaní těla a titulku (server má text i titulek, hledání ho najde), nová vlastnost, komentář, ruční verze, sdílení uživateli, veřejný odkaz. Neověřeno: nahrání obrázku a souboru, import a export, tmavý režim, skládací rozložení, Backspace přes softwarovou klávesnici.
- **Nalezené chyby:** server odmítá přístupový token s platností delší než asi 24 dní (přetečení časovače, WebSocket se hned zavře); klávesnice zakrývala pole komentáře (`imePadding`); u rychlého psaní se mohl použít blok o klávesu starší než dokument.
- **Zatím chybí:** offline cache v Room a psaní bez spojení, zapínání značek, ukotvené komentáře (potřebují relativní pozice Yjs v mostu), vzdálené kurzory, barvy voleb, vložení webu (jen řádek s odkazem).

### Poznámky: offline cache (D-064)
- **Strom a koš:** `NotesStore(api, cache)` při prvním načtení ukáže uloženou kopii (tabulka `meta`, klíče `notes.tree` a `notes.trash`), pak zkusí server. Bez spojení zůstane kopie a nad stromem se ukáže „Zobrazuji kopii uloženou v zařízení“ (`offline`), chybová hláška se ukáže jen když kopie není.
- **Obsah poznámky:** tabulka `note_docs` (Room verze 2, automatická migrace z 1) drží celý stav Yjs (`encodeState`), příznak neodeslaných změn a čas otevření. `NoteDocPersister` stav před připojením nahraje do dokumentu (`HocuspocusSession.restore`), ukládá 300 ms po každé změně a naposledy při zavření poznámky. Po připojení pošle běžný handshake (krok 1 a 2) rozdíl na server. Prázdný dokument, který ještě nikdy nedostal stav ze serveru, se neukládá.
- **Příznak `dirty`:** nastaví se při lokální úpravě i bez spojení a smaže, až server potvrdí vše po handshaku (`SyncStatus`). Takové poznámky se nikdy nevyhazují z cache. Stav v UI: „Bez spojení, uloženo v zařízení“, „Bez spojení, změny počkají na připojení“, „Ukládám…“, „Synchronizováno“.
- **Limit a úklid:** 200 poznámek, vyhazují se nejdéle neotevřené bez příznaku `dirty`. `RoomLocalStore.clearAll()` (přihlášení jiného účtu, odhlášení) maže i cache poznámek, tedy i neodeslané offline změny.
- **Záměrně vynecháno:** vytvoření, přesun, přejmenování a smazání uzlů a změna titulku bez spojení (online), vlastnosti panelu (`info`) a komentáře, historie, odkazy se bez spojení nenačtou, soubory a obrázky se nestahují do cache.
- **Ověřeno:** JVM testy (`NotesCacheTest`: strom offline, vyhazování, úpravy offline přežijí restart a dojdou na server, prázdný dokument). **Neověřeno:** na emulátoru ani zařízení, migrace Room 1 na 2 na reálné databázi, chování při ztrátě spojení za běhu, potvrzení `SyncStatus` skutečným Hocuspocus po restartu.
