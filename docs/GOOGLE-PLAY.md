# Google Play – záznam v obchodě

Podklady pro záznam aplikace v Play Console (D-049, D-074). Texty a grafika jsou v repu ve struktuře fastlane, takže se dají nahrát ručně i později automaticky (`fastlane supply`).

## Kde co je
- `remio-android/fastlane/metadata/android/<cs-CZ|en-US>/` – `title.txt` (max 30 znaků), `short_description.txt` (max 80), `full_description.txt` (max 4000, Play povoluje `<b>`), `changelogs/default.txt` nebo `changelogs/<versionCode>.txt` (max 500).
- `…/images/icon.png` (512 × 512, 32bit PNG), `featureGraphic.png` (1024 × 500, bez průhlednosti), `phoneScreenshots/` (1080 × 1920), `foldableScreenshots/` (sekce Play pro rozkládací zařízení, 3 až 8 snímků: 01 rozložený 1:1, 02 rozložený 4:3, 03 vnější displej 10:16, 04 rozložený 3:4, strany 960 až 3840 px), `sevenInchScreenshots/` (1440 × 2560, vnitřní displej Foldu jako 7" tablet), `tenInchScreenshots/` (2560 × 1600).
- Zdroje grafiky v `design/store/`: `icon.html` (varianty `a`, `b`, `c`), `feature.html`, `frame.html` (popisek nad screenshotem), surové screenshoty v `raw/<cs|en>/`. Všechno se přegeneruje příkazem `python3 design/store/render.py <varianta ikony>` (potřebuje Google Chrome a Pillow). Popisky screenshotů jsou v `render.py`.

## Jak vznikly screenshoty
Emulátor `Medium_Phone_API_37.0`, `adb shell wm size 1080x1920` a `wm density 420` (Play nepřijme poměr stran nad 2:1, 1080 × 2400 nejde), čas `adb shell settings put global auto_time 0` a `cmd alarm set-time` na sobotu 12. 12. 2026 9:41, stavový řádek v demo režimu (`com.android.systemui.demo`). Server z `docker compose` s ukázkovými účty `jana.cs@demo.test` a `emma.en@demo.test` (data naplněná přes `/sync/push`), aplikace s dočasným hákem pro `http://127.0.0.1:3000` přes `adb reverse` (jen v lokálním buildu, není v repu). Jazyk aplikace `adb shell cmd locale set-app-locales cz.remio.android --locales cs-CZ`. Fold: `wm size 1856x2160` (na šířku `2160x1856`) a `wm density 340` (asi 870 dp, aplikace pak ukáže dva panely; s hustotou 420 jen jeden), vnější displej `968x2376` a `420`, tablet `2560x1600` a `320`. Build s hákem stav v dočasném `git worktree`, ať se nesahá na rozpracované soubory. Po focení `wm size reset`, `wm density reset`, `settings put global auto_time 1`.

## Záznam v obchodě (Main store listing)
| Pole | Hodnota |
|---|---|
| Název | z `title.txt` |
| Výchozí jazyk | čeština (cs-CZ), překlad angličtina (en-US) |
| Kategorie | Aplikace, Produktivita |
| Značky (tags) | Úkoly, Seznamy úkolů, Připomínky, Poznámky (vybírá se ze seznamu Google) |
| Web | `https://github.com/lufigo/remio` (zatím, do vzniku stránky projektu) |
| E-mail | doplní majitel (veřejný, zobrazuje se v obchodě) |
| Zásady ochrany soukromí | `https://github.com/lufigo/remio/blob/main/PRIVACY.md` (zveřejněno 2026-12-11) |
| Cena | zdarma (D-078); v Google Play ji pak už nejde změnit na placenou |

## Obsah aplikace (App content)
- **Reklamy:** ne.
- **Přístup k aplikaci:** všechny funkce jsou za přihlášením. Návod pro recenzenta (anglicky): „remio needs a self-hosted server. Server address: https://remio.bitori.cz. Tap Verify server, then sign in with the e-mail and password below.“ Plus demo účet na ostré instanci s ukázkovými daty (D-068, D-075), stejný jako pro App Review. Účet založí majitel, heslo nikdy do repa.
- **Hodnocení obsahu (IARC):** kategorie „Utility, Productivity, Communication or Other“. Násilí, sex, jazyk, drogy, hazard: ne. Uživatelé spolu mohou komunikovat nebo sdílet obsah: ano (sdílené seznamy, poznámky, komentáře, veřejný odkaz na poznámku). Sdílí polohu: ne. Nákupy digitálního zboží: ne. Očekávaný výsledek: 3+ / Everyone s označením „Users Interact“.
- **Cílová skupina:** 18 a více (nižší věk spouští požadavky programu Families).
- **Zpravodajská aplikace, vládní aplikace, finanční funkce, zdraví:** ne.
- **Data safety:** viz níže.
- **Oprávnění:**
  - `USE_FULL_SCREEN_INTENT`: deklarace v Play Console. Play ho bez schválení odebírá aplikacím, které nejsou hovory ani budíky. Zdůvodnění: naléhavý úkol funguje jako budík, který zvoní přes celou obrazovku i v tichém režimu a opakuje se, dokud ho uživatel nepotvrdí (D-011, D-070). Pokud Google neschválí automatické udělení, aplikace už o oprávnění žádá na obrazovce „Aby připomínky zazněly včas“ a bez něj ukáže běžné oznámení.
  - `SCHEDULE_EXACT_ALARM`: deklarace nepotřebuje (uživatel ho povoluje ručně, D-049). `USE_EXACT_ALARM` aplikace nemá.
  - `READ_CALENDAR`, `WRITE_CALENDAR`: zrcadlení úkolů do kalendáře (D-050), jen po zapnutí v Nastavení. Kvůli nim jsou zásady ochrany soukromí povinné.

## Data safety (návrh, potvrdí majitel)
Google počítá jako „sběr“ každý přenos dat z telefonu, i na server, který si vybere uživatel. Jak se k tomu staví u self-hosted aplikací, Google výslovně neříká, proto konzervativní varianta:
- **Sbírá data:** ano. **Sdílí s třetími stranami:** ne. **Šifrováno při přenosu:** ano (jen HTTPS, D-022). **Lze požádat o smazání:** ano (vyžaduje smazání účtu, viz Blokery).
- Osobní údaje: jméno, e-mail – funkce aplikace, správa účtu, povinné.
- Fotky a videa, soubory a dokumenty – přílohy úkolů a poznámek, volitelné.
- Aktivita v aplikaci, jiný obsah vytvořený uživatelem – úkoly, seznamy, poznámky, komentáře, funkce aplikace, povinné.
- Kalendář se neuvádí: aplikace v něm jen vytváří události z úkolů a změnu převede zpět na úkol, události samotné z telefonu neodchází (D-050).
- ID zařízení nebo jiná ID – token FCM pro push (Firebase Messaging), funkce aplikace.
- Do popisu zásad patří věta, že data ukládá server, který provozuje uživatel nebo jeho správce, a vývojář k nim nemá přístup.

## Blokery před odesláním
1. **Zásady ochrany soukromí** jsou zveřejněné v `PRIVACY.md` (vydavatel Filip Šich, kontakt hello@bitori.cz). Smazání účtu popisují přes provozovatele serveru; až přibude v aplikaci, text upravit. Stránka `/privacy` na serveru (D-068) je zvlášť, popisuje konkrétní instanci.
2. **Smazání účtu:** Play vyžaduje u aplikací s registrací smazání účtu v aplikaci a webový odkaz. Server `DELETE /me` je rozpracovaný (D-069), Android ho v UI nemá. Webová stránka může vysvětlit, že účet je na serveru uživatele a smaže se v aplikaci nebo na webu dané instance.
3. **Návod k instalaci serveru pro uživatele:** popis odkazuje na GitHub, README je ale česky a pro vývojáře. Chybí krátký anglický návod (Docker compose, HTTPS) (D-074).
4. Ikona: zvolená varianta C (kroužek s fajfkou), stejná je i adaptivní ikona aplikace.
5. Aplikace je zdarma (D-078), platební profil není potřeba. Vydavatel v Play je organizace BMSL KV, s.r.o.
6. Deklarace `USE_FULL_SCREEN_INTENT` (výše).
