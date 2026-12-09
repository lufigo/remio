# Prompt: poznámky v Androidu (živá editace)

Zkopíruj do nové relace Claude Code v kořeni repa `lufigo/remio` na druhém PC (větev `notes-spike`, nebo `main`, pokud už byl PR č. 9 sloučen).

```
Pracuješ v monorepu remio. Úkol: přidat do Android aplikace (`remio-android/`) modul Poznámky včetně živé editace v reálném čase (rozhodnuto: první verze umí live edit, ne jen čtení).

Nejdřív si přečti: CLAUDE.md, AGENTS.md (část Android), docs/ANDROID-NOTES.md (soupis všeho z webu a doporučené pořadí), docs/NOTES.md (technický návrh a výsledky kroků), docs/decisions.md (D-054 až D-063, D-047 až D-053), api/openapi.yaml (sekce /notes/...). Server a web jsou hotové a nasazené, vzor chování je web (`web/src/components`, `web/src/components/notes`, `web/src/lib/notes.svelte.ts`) a návrh v artefaktu https://claude.ai/artifact/G7u6CY93djfNkSDHm5bFKc (stránky Poznámky a Poznámky mobil).

Pravidla:
- Nic nerozhoduj sám, ptej se (AskUserQuestion) na všechno nejasné. Jako první se zeptej na volbu Yjs/Hocuspocus klienta pro Kotlin (viz níže), než napíšeš kód.
- Kód a komentáře anglicky, dokumentace česky, UI česky a anglicky, ikony jen Tabler (D-046), Android dynamické barvy (D-027). Staví se podle skillu claude-android-ninja.
- Build: `cd remio-android && JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" ./gradlew :core:testDebugUnitTest :app:assembleDebug` (cesta k JBR se může na tomto PC lišit). Před každým APK zvyš `local` verzi v `remio-android/app/build.gradle.kts` o 1.
- Tag `v*`, `server-v*`, `android-v*` ani release build nikdy nevytvářej bez výslovného souhlasu majitele.
- Žádná tajemství do repa (`google-services.json`, keystore).
- Každá změna sync nebo logiky musí mít test (core má testy na JVM, MemStore + FakeApi).
- Po většině kroků proveď commit a nabídni push, na konci bloku práce nabídni `/project-docs sync`.

Technický základ (ověř v docs/NOTES.md a kódu serveru, `server/src/modules/notes/ws.ts`):
- Poznámky nejsou v /sync, je to REST `/api/v1/notes/...` plus SSE událost `notesChanged` pro obnovu stromu.
- Obsah poznámky je Yjs dokument: `default` je XML fragment (Tiptap/ProseMirror schéma, viz `web/src/components/notes/extensions.ts`), `props` je mapa vlastností. Živé spojení je WebSocket Hocuspocus (`/api/v1/notes/...ws`, název dokumentu = id poznámky). Server kontroluje hlavičku `Origin` (musí odpovídat PUBLIC_URL) a přístup tokenem.
- Na JVM není hotový Hocuspocus klient. Největší rozhodnutí: (a) Yrs (Rust implementace Yjs) přes JNI/UniFFI (např. `y-crdt`/`yrs-kt`), plus vlastní klient protokolu Hocuspocus (y-protocols sync a awareness, obalené v Hocuspocus zprávách), (b) WebView s Tiptapem z webu a Kotlin jen jako obálka (nejrychlejší, nativní vzhled slabší), (c) nativní Compose editor nad vlastní reprezentací. Předlož mi srovnání a doporuč, nerozhoduj.
- Editor musí zachovat schéma bloků z webu, jinak se dokumenty rozbijí mezi klienty: odstavce, nadpisy, seznamy, úkolový seznam, citace, kód, callout, tabulka, obrázek, soubor, vložení webu, odkaz na poznámku `[[`, zmínka `@`, `taskRef`.

Pořadí práce (potvrď se mnou):
1. Rozhodnutí o Yjs/editoru (prototyp: otevřít poznámku, vidět živé změny z webu a posílat vlastní).
2. Strom, kolekce, koš, role (REST, bez Yjs).
3. Čtení a živá editace poznámky, vlastnosti (zobrazení i úprava, výchozí hodnoty u nové poznámky).
4. Soubory a obrázky, odkazy a zmínky, přítomnost ostatních.
5. Úkol z textu, historie, komentáře, šablony, správa vlastností v nastavení (sekce Poznámky), sdílení a veřejné odkazy, hledání nad úkoly i poznámkami, import a export.
Po každém kroku ověř na emulátoru nebo zařízení (včetně skládacího rozložení, D-053) a zapiš výsledek do docs/ANDROID.md a docs/NOTES.md.
```
