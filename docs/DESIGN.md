# remio – návrh řešení

## Přehled architektury
Server drží zdroj pravdy v Postgresu a vystavuje REST API + SSE. Každý klient má lokální databázi (offline-first) a synchronizuje změny na pozadí. Všechno jede přes HTTPS.

```mermaid
flowchart LR
  A[Apple / Android / Windows / Linux klient<br/>lokální DB] <-->|HTTPS pull/push, SSE| B[Server TypeScript]
  W[Web klient + admin<br/>online s cache] <-->|HTTPS| B
  B --> C[(Postgres)]
  B --> F[(Disk: přílohy)]
  B -->|silent push| P[APNs / FCM]
  A -->|OIDC PKCE| I[PocketID]
  B -->|ověření| I
```

## Vzhled (návrh)
- Interaktivní návrh je v artefaktu [remio – návrh](https://claude.ai/artifact/G7u6CY93djfNkSDHm5bFKc): stránka Android (Material 3, tmavý režim, dynamické barvy, sdílení, notifikace, alarm, nastavení) a stránka Web (aplikace a administrace, vychází z původního HTML). Původní prototyp je v `design/index.html`.
- Pohyb podle pravidel Emil Kowalski: křivky `ease-out`, doby pod 300 ms, `:active scale(.97)`, bez animace u klávesových zkratek, hover jen na myši, respekt k reduced-motion. Tabulka je v `design/index.html`.
- Web a Apple klienty sdílejí vizuální řeč (dlaždice smart seznamů, barvy seznamů, světlý Apple styl), Android používá Material 3 s dynamickými barvami (D-027).

Poznámky (D-054 až D-064) má web, server a Android, viz [NOTES.md](NOTES.md). Apple obrazovky poznámek a přepínač (iPad, iPhone) jsou v artefaktu (D-065).

## Komponenty
| Komponenta | Odpovědnost | Technologie |
|---|---|---|
| server | API, sync, auth, push, úklid | TypeScript, Node.js LTS, Fastify, Zod, Drizzle, OpenAPI (viz [SERVER.md](SERVER.md)) |
| web | Plný klient a administrace | Svelte 5 + Vite + TypeScript (D-041); administrace je součást webu (`#/admin`), ikony jen Tabler (D-046), písmo a rozestupy v `rem` |
| apple | iPad, iPhone, později Mac (`apple/`, D-066, [APPLE.md](APPLE.md)) | SwiftUI, GRDB, `RemioCore` (Swift package), iOS 18 a macOS 15 |
| android | Android klient (`remio-android/`, D-047) | Kotlin, Compose, Room, Retrofit/OkHttp, Hilt, WorkManager, FCM |
| api | OpenAPI spec a generované klienty | OpenAPI |

**Android: rozložení podle šířky okna** (D-053, `ui/Layout.kt`): pod 600 dp telefon se spodní lištou (i vnější displej skládacího telefonu); 600–839 dp boční lišta a seznam, detail jako panel zprava; 840–1099 dp boční lišta, seznam a detail; od 1100 dp navíc stálý sloupec seznamů. V rozloženích s lištou jsou „Nový úkol“ a hledání jen v liště, pod 1100 dp se seznamy vysouvají z lišty.

## Datový model (první náčrt)
Podrobný návrh tabulek je v [DATA-MODEL.md](DATA-MODEL.md), protokol syncu v [SYNC.md](SYNC.md).

- **User** – identita z PocketID, role admin/uživatel.
- **Device** – zařízení uživatele, push token, refresh token.
- **List** – název, barva, ikona, vlastník; členové (List↔User).
- **Tag** – patří seznamu, název, barva.
- **Task** – název, poznámky, datum a čas připomínky (floating), celodenní, naléhavé, vlajka, priorita, opakování + konec, předběžná připomínka, seznam, řešitel, nadřazený úkol (podúkol, jedna úroveň), pozice, stav splnění.
- **TaskTag**, **Attachment** (metadata, soubor na disku), **CompletionHistory** (záznamy splnění opakovaných úkolů).
- Každá entita má `updated_at` po polích, verzi/kurzor a `deleted_at` (tombstone).

## Sync
- Push: klient pošle frontu změn. Pull: klient stáhne změny od posledního kurzoru.
- Konflikty: last-write-wins po polích (D-005).
- Okamžitost: SSE na klientech v popředí, tichý push (APNs/FCM) na pozadí, ruční sync (pull-to-refresh, tlačítko).
- Klient synchronizuje vyřízené jen za posledních 90 dní, starší na vyžádání (D-024).

## Připomínky
- Klient plánuje lokální notifikace z lokální DB (okno nejbližších kvůli limitu 64 na iOS).
- Server push je záloha a probuzení syncu.
- Naléhavé: iOS 26+ AlarmKit, starší time-sensitive s opakováním (D-070), Android high-priority kanál s opakováním do potvrzení.
- Celodenní: výchozí čas 9:00 (nastavitelné). Notifikace přiřazených úkolů dostane jen řešitel, jinak tvůrce.

## Integrace
| Systém | Směr | Způsob | Poznámka |
|---|---|---|---|
| PocketID | in | OIDC (PKCE) | server vymění za vlastní tokeny, první přihlášený je admin |
| APNs | out | HTTP/2 | tichý push, klíč v konfiguraci |
| FCM | out | HTTP v1 | tichý push, klíč v konfiguraci |

## Tech stack
- Server: TypeScript, Node.js LTS, pnpm, Fastify, Postgres, Drizzle, Zod, OpenAPI.
- Klienti: nativně Swift (SwiftUI) a Kotlin (Compose), Windows nativně ve WinUI 3 (.NET), zatím jen návrh v `lufigo/remio-win` (D-117); Linux později (D-052, technologie se teprve rozhodne).

## Nasazení a provoz
- Self-hosted Docker, reverse proxy (např. Caddy) s Let's Encrypt, HTTP→HTTPS a HSTS.
- Přílohy na disku serveru, limit ~25 MB/soubor, čtení jen přes autorizované API.
- Zálohy: dokumentovaný `pg_dump` + přílohy na hostiteli; export z administrace.
- Soft delete, fyzické smazání po 30 dnech včetně příloh.

## Bezpečnost
- Pouze TLS, bez pinningu a bez E2E (D-022). iOS ATS, Android cleartext vypnut.
- Tokeny v Keychainu / Android Keystore. Autorizace podle členství v seznamu.
- Klíče APNs/FCM a OIDC secret jen v konfiguraci instance, ne v repu.

## Otevřené otázky návrhu
- Lokální DB klientů (GRDB, Room).
- Pravidla předběžné připomínky u opakování.
- Politika přijímání nových uživatelů z PocketID (schvalování, skupina) a ochrana prvního přihlášení.
- Výchozí seznam a chování značek při rychlém zadání.
- Server push pro floating time (pásmo zařízení) a plánovač připomínek.
- Import z Apple Reminders (aspoň jednorázový EventKit/CSV).

## Vydání a nasazení (D-044, D-045)
- Vydání jede z tagu `v*` ve workflow `.github/workflows/release.yml` (D-051): testy serveru a Androidu, schválení majitelem v environmentu `release`, nativní build `linux/amd64` a `linux/arm64` spojený do jednoho tagu v `ghcr.io/lufigo/remio` (`X.Y.Z`, `X.Y`, `latest`), podepsané APK a AAB a jeden GitHub Release se soubory všech platforem.
- Server se nasazuje `docker compose pull && up -d` (verzi lze připnout `REMIO_TAG`), TLS řeší reverzní proxy mimo stack. Postup a zálohy v [OPERATIONS.md](OPERATIONS.md).

## Chování klientů sjednocené s webem
Web je referenční implementace, nativní klienty (Android, iPad, iPhone, Mac) mají přebrat stejné chování. Obrazovky jsou v designovém artefaktu (Android, iPad a iPhone).
- **Menu na dlouhé podržení (Android) a kontextové menu (Apple):** úkol má Označit jako dokončené (u hotového Označit jako nedokončené), Upravit, Sdílet a Smazat. Seznam má Upravit, Vzhled, Označit vše jako dokončené (vypnuté u prázdného seznamu), Sdílení a Smazat seznam, nevlastníkovi se místo mazání nabízí Opustit seznam.
- **Smazání bez potvrzení (D-042):** úkol i seznam jdou do koše a hláška „smazán“ nabídne Vrátit (asi 8 s). Potvrzení zůstává jen u nevratných akcí. Koš nemá ruční vysypání (D-015).
- **Starší vyřízené (D-024):** vyřízené starší než 90 dní se do syncu nezahrnují, Vyřízené je dotáhnou na vyžádání přes `GET /archive` a ukážou jen ke čtení.
- **Chytré zadání (D-043):** datum, čas, opakování, `#značka` a priorita `!` se čtou z napsaného řádku, vzor je `web/src/lib/smart.ts` a jeho testy.
- **Ikony seznamu (D-046):** `icon` je název ikony Tabler, výběr nabízí celou sadu s filtrem podle názvu a klíčových slov, ikona je bílá na barvě seznamu. Nativní klient musí názvy namapovat nebo přibalit Tabler.
- **Smart seznamy:** Dnes seskupuje Po termínu a Dnes, v postranním panelu je chip Všechny značky.

- **Pohyb a odezva (2026-12-14):** všechny klienty se řídí zásadami z videa „10 design tips“, podrobně v `docs/APPLE.md` a `docs/ANDROID.md` (Pohyb a odezva). Na webu:
  - Kliknutí na kroužek úkolu (`TaskRow`) kroužek vyplní, fajfka naskočí s odrazem a kolem se rozvlní kruh, úkol se splní až asi po 0,7 s. Znovuotevření, klávesnice, menu a omezený pohyb (`prefers-reduced-motion`) splní hned. Když řádek zmizí během pulzu, úkol se splní stejně.
  - Zaškrtávací seznam v textu poznámky a úkol z řádku (`taskRef`) při zaškrtnutí políčko odrazí a rozvlní kolem něj kruh (`pulse` v `notes/Editor.svelte`), políčko bere kliknutí i kus kolem (větší na dotykové obrazovce). V prohlížeči zatím nevyzkoušeno.
  - Kroužek bere kliknutí ve čtverci 44 px, malá tlačítka + ve stromu poznámek ve větší ploše, rozložení se nemění. Praporek v řádku se prolne (`pop` v `lib/motion.ts`), tečka synchronizace mění barvu plynule.
  - Kontextové menu umí položku Více (`{ more: [...] }` v `MenuItem`), která ukáže vzácné akce se šipkou zpět. Kolekce, složka a poznámka mají časté akce nahoře, vzhled, šablonu, import a export pod Více, smazání oddělené na konci.
  - Změny stromu poznámek se ukážou hned; nepovedenou změnu klient vrátí po položkách (ne snímkem celého stromu, aby se souběžná selhání nepřepsala) a pak načte strom ze serveru. Testy v `web/test/notes.test.ts`.
  - Obrázek v poznámce, který ještě není stažený, se po načtení odkryje shora dolů (450 ms), obrázek z mezipaměti prohlížeče se ukáže hned.
