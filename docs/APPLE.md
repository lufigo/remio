# remio – Apple (iPad, iPhone, později Mac)

Klient v `apple/` (D-066 až D-071). Obrazovky jsou v designovém artefaktu (iPad a iPhone, D-040, D-065), chování sjednocené s webem v [DESIGN.md](DESIGN.md). Stav: rozhodnuto 2026-12-11, implementace nezačala.

## Stack (D-066)
- Jeden `.xcodeproj` se synchronizovanými složkami, jeden multiplatformní SwiftUI target. Minimum iOS a iPadOS 18, Mac (macOS 15, nativně) se později zapne jako další destinace.
- `RemioCore` (lokální Swift package): model, GRDB, sync (HLC, UUIDv7, fractional index, pull/push, SSE), API nad `URLSession`, opakování. Testy Swift Testing bez simulátoru, testovací vektory převzaté ze serveru, webu a Androidu.
- Aplikace: SwiftUI, `@Observable`, Swift 6 se striktní souběžností. Jediná cizí závislost GRDB.
- Přihlášení: `ASWebAuthenticationSession`, OIDC PKCE přes PocketID (D-017). Adresa serveru předvyplněná `remio.bitori.cz` (D-068), jen HTTPS (D-022).
- Ikony: SF Symbols v rozhraní, Tabler u ikon seznamů a kolekcí (D-067).
- Identifikátory: bundle `cz.remio.app`, App Group `group.cz.remio`, účet Apple Developer na organizaci.

## Etapa 1 (D-071)
1. Kostra: projekt, `RemioCore`, schéma GRDB, HLC, UUIDv7, fractional index s testy.
2. Server: `DELETE /me` s předáním sdílených seznamů a kolekcí nejdéle připojenému členovi (D-069), stránky `/privacy` a `/support`.
3. Přihlášení, sync pull/push, SSE.
4. UI iPad-first: sidebar, chytré seznamy, seznamy, úkoly, detail. iPhone kompaktně.
5. Připomínky (floating time, okno nejbližších kvůli limitu 64), naléhavé (AlarmKit na 26+, jinak 5 opakování po 2 minutách, D-070), tichý push APNs, sync na pozadí.
6. Sdílení a přiřazování, koš, hledání, nastavení, smazání účtu.
7. Klávesové zkratky a drag & drop na iPadu, přístupnost (tmavý režim, Dynamic Type, VoiceOver, Reduce Motion), čeština a angličtina (String Catalog).
8. Příprava na App Store: ikona, privacy manifest, štítky soukromí a přístupnosti, poznámky pro review s demo účtem, TestFlight.

Po každém kroku commit v `main` a kontrola s majitelem. Etapa 2 jsou poznámky (D-065) přes `yrs-bridge` pro Swift, potom Mac.

## App Store (D-068)
- Veřejně v App Store, předtím TestFlight. Upload ručně z Xcode, vydání spouští jen majitel.
- Review dostane demo účet PocketID na ostrém serveru a adresu serveru v poznámkách.
- Smazání účtu v aplikaci (5.1.1(v)), privacy policy a support URL ze serveru, štítky soukromí: kontakt, obsah od uživatele, identifikátory zařízení pro push, bez sledování. `ITSAppUsesNonExemptEncryption = NO`.
- Oprávnění žádat až v kontextu (notifikace při první připomínce, AlarmKit při prvním naléhavém úkolu) s vysvětlujícím textem.

## Před začátkem potřebuje majitel
- V PocketID povolit redirect aplikace (přesný tvar doplní krok 3).
- V Apple Developer založit App ID `cz.remio.app` s Push Notifications, Time Sensitive Notifications a App Group `group.cz.remio`. APNs klíč `.p8` na server (`docs/OPERATIONS.md`).
- Demo účet pro App Review v PocketID.

## Po první verzi
Chytré zadání, přílohy, widgety, App Intents, share extension (D-038), zrcadlení do kalendáře přes EventKit (jako D-050).
