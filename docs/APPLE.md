# remio – Apple (iPad, iPhone, později Mac)

Klient v `apple/` (D-066 až D-071). Obrazovky jsou v designovém artefaktu (iPad a iPhone, D-040, D-065), chování sjednocené s webem v [DESIGN.md](DESIGN.md). Stav: rozhodnuto 2026-12-11, implementace nezačala. Před Apple klientem jsou na řadě místní účty (D-073, D-075).

## Stack (D-066)
- Jeden `.xcodeproj` se synchronizovanými složkami, jeden multiplatformní SwiftUI target. Minimum iOS a iPadOS 18, Mac (macOS 15, nativně) se později zapne jako další destinace.
- `RemioCore` (lokální Swift package): model, GRDB, sync (HLC, UUIDv7, fractional index, pull/push, SSE), API nad `URLSession`, opakování. Testy Swift Testing bez simulátoru, testovací vektory převzaté ze serveru, webu a Androidu.
- Aplikace: SwiftUI, `@Observable`, Swift 6 se striktní souběžností. Jediná cizí závislost GRDB.
- Přihlášení (D-075): nativní formulář e-mail a heslo, tlačítko „Přihlásit přes …“ přes `ASWebAuthenticationSession` s PKCE (D-017), „Vytvořit účet“, vše podle `/auth/config`. Adresu serveru zadá uživatel, není předvyplněná (D-074), jen HTTPS (D-022).
- Ikony: SF Symbols v rozhraní, Tabler u ikon seznamů a kolekcí (D-067).
- Identifikátory: bundle `cz.remio.app`, App Group `group.cz.remio`, účet Apple Developer na organizaci.

## Předtím (D-073)
- Server, web, Android: místní účty, přihlášení e-mailem, registrace a pozvánky, volitelný OIDC a SMTP (D-075).
- Artefakt: dokreslit Apple obrazovky přihlášení (e-mail a heslo, tlačítko OIDC) a registrace, oprávnění, nastavení se smazáním účtu, koš, hledání, prázdné stavy, stav synchronizace. Majitel schválí.

## Etapa 1 (D-071, rozšířeno D-073)
1. Kostra: projekt, `RemioCore`, schéma GRDB, HLC, UUIDv7, fractional index s testy.
2. Server: `DELETE /me` s předáním sdílených seznamů a kolekcí nejdéle připojenému členovi (D-069), stránky `/privacy` a `/support`.
3. Přihlášení (e-mail a heslo nebo tlačítko OIDC), registrace, sync pull/push, SSE.
4. UI iPad-first: sidebar, chytré seznamy, seznamy, úkoly, detail. iPhone kompaktně.
5. Připomínky (floating time, okno nejbližších kvůli limitu 64), naléhavé (AlarmKit na 26+, jinak 5 opakování po 2 minutách, D-070), tichý push APNs, sync na pozadí.
6. Sdílení a přiřazování, chytré zadání (port `web/src/lib/smart.ts` s testy), přílohy, koš, hledání, nastavení, smazání účtu.
7. Klávesové zkratky a drag & drop na iPadu, přístupnost (tmavý režim, Dynamic Type, VoiceOver, Reduce Motion), čeština a angličtina (String Catalog).
8. Příprava na App Store: ikona, privacy manifest, štítky soukromí a přístupnosti, poznámky pro review s demo účtem, TestFlight.

Po každém kroku commit v `main` a kontrola s majitelem. Etapa 2 jsou poznámky (D-065) přes `yrs-bridge` pro Swift, potom Mac.

## App Store (D-068, D-074)
- Placená aplikace (jednorázová cena, bez nákupů v aplikaci), Universal Purchase pro iPhone, iPad a později Mac, Family Sharing. Popis jasně řekne, že je potřeba vlastní server remio, a odkáže na návod.
- Předtím TestFlight. Upload ručně z Xcode, vydání spouští jen majitel.
- Review dostane místní demo účet (D-075) na ostrém serveru a adresu serveru v poznámkách.
- Smazání účtu v aplikaci (5.1.1(v)), privacy policy a support URL ze serveru, štítek soukromí „Data Not Collected“ (data jsou na serveru uživatele). `ITSAppUsesNonExemptEncryption = NO`.
- Podmínky užití (otevřená registrace) vedle `/privacy` a `/support`.
- Oprávnění žádat až v kontextu (notifikace při první připomínce, AlarmKit při prvním naléhavém úkolu) s vysvětlujícím textem.

## Před začátkem potřebuje majitel
- Pro OIDC přihlášení v PocketID povolit redirect aplikace (přesný tvar doplní krok 3).
- V Apple Developer založit App ID `cz.remio.app` s Push Notifications, Time Sensitive Notifications a App Group `group.cz.remio`. APNs klíč `.p8` na server (`docs/OPERATIONS.md`).
- Demo účet pro App Review, před každým odesláním zkontrolovat, že existuje a má ukázková data (recenzent může zkusit smazání účtu).
- V App Store Connect rezervovat název aplikace, podepsat Paid Applications Agreement, vyplnit daně a banku, zvolit cenu.

## Nesrovnalosti v návrhu (artefakt, ke srovnání při dokreslování)
- Domovská obrazovka iPhonu nemá chytrý seznam Naléhavé ani Značky, iPad sidebar je má.
- Přepínač Úkoly a Poznámky je v návrhu iPadu i iPhonu, poznámky ale přijdou v etapě 2: v první verzi skrytý.
- Text „Naléhavá připomínka zazní jako alarm i při tichém režimu, dokud ji nepotvrdíš“ platí jen pro iOS 26+ (AlarmKit), na iOS 18 až 25 musí znít jinak (D-070).
- Detail na iPhonu nemá řádky Předběžná připomínka, Značky, Podúkoly a Přílohy, které iPad má.

## Po první verzi
Widgety, App Intents, share extension (D-038), zrcadlení do kalendáře přes EventKit (jako D-050).
