# App Store – záznam a odeslání

Podklady pro iPhone a iPad v App Store Connect (D-068, D-069, D-074). Texty jsou v repu ve struktuře fastlane (`deliver`), nahrávají se ručně, stejně jako build z Xcode. Vydání spouští jen majitel.

## Kde co je
- `apple/fastlane/metadata/<cs|en-US>/`: `name.txt` (max 30 znaků), `subtitle.txt` (30), `keywords.txt` (100, čárky bez mezer), `promotional_text.txt` (170, dá se měnit bez nové verze), `description.txt` (4000, bez HTML), `release_notes.txt`, `privacy_url.txt`, `support_url.txt`, `marketing_url.txt`.
- `apple/fastlane/metadata/review_information/notes.txt`: poznámky pro App Review (anglicky). Demo e-mail a heslo jen do formuláře App Store Connect, nikdy do repa.
- Ikona: `apple/Remio/Assets.xcassets/AppIcon.appiconset` (1024 × 1024, světlá, tmavá a tónovaná), generuje ji `python3 apple/Tools/appicon.py` (Pillow), vzhled stejný jako Android a Google Play.
- Privacy manifest: `apple/Remio/PrivacyInfo.xcprivacy` (bez sledování, bez sbíraných dat, `UserDefaults` s důvodem `CA92.1`); GRDB má vlastní manifest ve svém bundlu.

## Záznam v obchodě
| Pole | Hodnota |
|---|---|
| Název, podtitul, popis, klíčová slova | z `apple/fastlane/metadata/<jazyk>/` |
| Hlavní jazyk | čeština, překlad angličtina (U.S.) |
| Kategorie | Produktivita (vedlejší volitelně Nástroje) |
| Zásady ochrany soukromí | `https://github.com/lufigo/remio/blob/main/PRIVACY.md` |
| Podpora | `https://github.com/lufigo/remio/issues` (do vzniku stránky projektu) |
| Marketing | `https://github.com/lufigo/remio` |
| Copyright | `2026 Filip Šich` |
| Cena | placená, jednorázově, bez nákupů v aplikaci (D-074), částku zvolí majitel |
| Universal Purchase | jedna aplikace pro iPhone a iPad (a později Mac), Family Sharing zapnout |
| Licenční smlouva | standardní EULA Applu |

Popis jasně říká, že aplikace potřebuje vlastní server remio, a odkazuje na návod (D-074). Popis zmiňuje jen funkce, které klient umí; poznámky, kalendář a widgety přijdou později a do popisu patří až s nimi.

## Soukromí (App Privacy, návrh, potvrdí majitel)
- **Data Not Collected.** Apple počítá jako sběr data, ke kterým má přístup vývojář nebo jeho partneři. remio posílá data jen na server, který si zvolí a provozuje uživatel (D-074, žádná služba), vývojář k nim přístup nemá. Push jde přes APNs bez obsahu úkolů.
- Sledování (ATT): ne. Reklama ani analytika: žádná.
- Pokud by majitel jednou nabízel server jako službu, štítek se musí změnit (kontaktní údaje, obsah od uživatele, identifikátory zařízení).

## Přístupnost (Accessibility Nutrition Labels, návrh)
Uvádět jen to, co jde u běžných úkolů (přihlášení, nový úkol, splnění, detail, sdílení, nastavení) ověřit na zařízení:
- **Dark Interface:** ano (ověřeno v simulátoru na iPhonu i iPadu).
- **Reduced Motion:** ano (animace se při Reduce Motion vypínají).
- **Larger Text, VoiceOver, Voice Control:** až po projití běžných úkolů na zařízení s největším písmem a se zapnutým VoiceOverem a Voice Control. Kód je na to připravený (Dynamic Type, popisky, akce VoiceOveru), naživo zatím neověřeno.
- **Differentiate Without Color Alone, Sufficient Contrast:** až po kontrole (barva seznamu nese jen doplňkovou informaci, stav úkolu má i symbol).
- **Captions, Audio Descriptions:** neuvádět, aplikace nemá video ani zvukový obsah.

## Věkové hodnocení (návrh)
Všechny kategorie obsahu „žádné“. Obsah od uživatelů a komunikace: aplikace sdílí seznamy jen mezi účty na serveru uživatele, nemá veřejný obsah ani chat. Očekávané hodnocení 4+.

## Export compliance
`ITSAppUsesNonExemptEncryption = NO` je v buildu (jen HTTPS přes systém), formulář se na každou verzi neptá.

## App Review
- Poznámky z `review_information/notes.txt`, adresa serveru `https://remio.bitori.cz`, demo účet (místní účet podle D-075) v poli Sign-In Information.
- Před každým odesláním zkontrolovat, že demo účet existuje a má ukázková data: sdílený seznam s druhým členem, úkoly s datem, naléhavý úkol, přílohu. Recenzent může účet smazat (5.1.1(v)), pak ho znovu založit.
- Kontaktní údaje pro review vyplní majitel.

## Screenshoty
Hotové v `apple/fastlane/screenshots/<cs|en-US>/` (rozložení pro fastlane `deliver`), na každý jazyk 5× iPhone 6,9" (1320 × 2868) a 2× iPad 13" na šířku (2752 × 2064), PNG bez alfy. Menší velikosti si App Store odvodí. Při ručním nahrávání v App Store Connect: iPhone soubory do 6,9", iPad do 13".

- Popisky a pořadí jsou v `SHOTS` v `apple/Tools/screenshots.py`, rámeček v `apple/Tools/screenshot-frame.html` (gradient jako ikona). Znovu vyrenderovat: `python3 apple/Tools/screenshots.py` (potřebuje Chrome a Pillow).
- Surové snímky jsou v `apple/Tools/shots/raw/<cs|en>/`: simulátor iPhone 18 Pro Max a iPad Pro 13" (M5), Debug build proti serveru v dockeru, čas 9:41 (`xcrun simctl status_bar <udid> override --time 9:41 ...`), snímek přes `xcrun simctl io <udid> screenshot`, aplikace spuštěná s `-AppleLanguages (cs)` nebo `(en)`.
- Data: ukázkové účty `jana.cs@demo.test` a `emma.en@demo.test` s vymyšlenými seznamy, nahrané přes `/sync/push` jen na lokálním serveru. Heslo ani skript v repu nejsou.
- Přihlášení obstaral dočasný kód v `AppModel.load()` (e-mail a heslo z proměnných prostředí), který se do repa necommituje.
- iPad: stavový řádek ukazuje datum v jazyce systému, proto má simulátor pro anglické snímky systémový jazyk angličtinu. Úchyt pro změnu velikosti okna vpravo dole skript přemaluje.

## Build a TestFlight (dělá majitel)
1. V Xcode u targetu Remio zvolit tým (Signing & Capabilities). App ID `cz.remio.app` s Push Notifications a Time Sensitive Notifications; `aps-environment` se při exportu pro App Store přepne na produkci sám. App ID jde zaregistrovat ručně (Certificates, Identifiers & Profiles → Identifiers → App IDs, Explicit `cz.remio.app`, zaškrtnout jen tyto dvě schopnosti), nebo ho založí Xcode při automatickém podepisování.
2. Zvýšit `MARKETING_VERSION` (verze v obchodě) a `CURRENT_PROJECT_VERSION` (číslo buildu, každý upload o 1 výš).
3. Product → Archive (Any iOS Device), v Organizeru Distribute App → App Store Connect → Upload.
4. V App Store Connect build projde zpracováním, pak TestFlight (interní testeři bez review, externí přes Beta App Review se stejnými poznámkami).
5. Po vyzkoušení na zařízení: verze v App Store, vybrat build, odeslat k review. Vydání ručně.

Kontrola bez podpisu (ověřeno 2026-12-12): `xcodebuild -project apple/Remio.xcodeproj -scheme Remio -configuration Release -destination 'generic/platform=iOS' -archivePath /tmp/Remio.xcarchive archive CODE_SIGNING_ALLOWED=NO`.

## Před odesláním chybí
- Ověření na skutečném zařízení: připomínky, AlarmKit, push APNs, VoiceOver a Dynamic Type.
- Majitel: Paid Applications Agreement, daně a banka, rezervace názvu, demo účet. APNs klíč je na serveru od 2026-12-12 (`docs/OPERATIONS.md`).
