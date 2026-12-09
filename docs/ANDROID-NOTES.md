# Poznámky na Androidu – seznam změn z webu

Stav k 2026-12-09. Android klient (`remio-android/`) zatím žádný modul poznámek nemá (jen úkoly). Tohle je soupis všeho, co vzniklo na webu (D-054 až D-063) a co bude potřeba přenést. Podrobnosti a důvody jsou v [NOTES.md](NOTES.md), API v [../api/openapi.yaml](../api/openapi.yaml). **Rozhodnuto 2026-12-09:** první verze umí i živou editaci (ne jen čtení a export). Hotový prompt pro novou relaci je v [ANDROID-NOTES-PROMPT.md](ANDROID-NOTES-PROMPT.md).

## 1. Základ (technicky závazný)
- Poznámky nejsou v `/sync`, je to prosté REST (`/api/v1/notes/...`) a pro obsah živé spojení WebSocket (Hocuspocus, Yjs). Stav kolekcí a stromu se načítá `GET /notes/tree` a po `notesChanged` ze SSE.
- Obsah poznámky je Yjs dokument (`default` = XML fragment, `props` = mapa vlastností). Na JVM není Hocuspocus klient: je třeba Yjs implementace pro Kotlin (např. Yrs přes JNI) nebo vlastní protokol; **to je největší riziko a rozhodnutí před startem.** Alternativa: na telefonu jen čtení a export přes REST.
- WebSocket kontroluje `Origin`, nativní klient ho musí posílat shodný s `PUBLIC_URL`, jinak spojení padne. Přihlášení tokenem stejně jako ostatní API.
- Dokument se na serveru ukládá se zpožděním (2 s, max 10 s), poslední klient ho uloží hned.

## 2. Strom a organizace
- Kolekce (barva, ikona, pořadí), složky a poznámky; pořadí fractional index. Role v kolekci: vlastník, editor, čtenář; k tomu sdílení jedné poznámky (`shared` v `/tree`).
- Koš s obnovou, smazání jde do koše bez potvrzení a s „Vrátit“; úklid po 30 dnech na serveru. Počet v koši u položky Koš.
- Menu položky: Přejmenovat, Ikona a barva (složka i poznámka mají `color`), Duplikovat (`POST /notes/nodes/:id/duplicate`, složka rekurzivně do 500 položek), Přesunout do… (strom, mezi kolekcemi jen vlastník), Sdílet, Smazat.
- Zkratky N a F2 na webu nemají na telefonu smysl, na tabletu s klávesnicí ano.

## 3. Editor
- Bloky: odstavec, nadpisy, odrážky, číslovaný seznam, úkolový seznam, citace, blok kódu, odstavec `> [!info]`, oddělovač, tabulka, obrázek, soubor, vložení webu.
- Slash menu: skupiny, název s podtitulkem, patička s nápovědou; na dotyku spíš tlačítko „+“ nad klávesnicí.
- Sdílené kurzory a přítomnost ostatních (`awareness`), stav „Uloženo / Ukládám…“ podle nepotvrzených změn.
- Vložení webu: jen `https://` s doménovým jménem, WebView bez přístupu k aplikaci (žádný JS most, bez cookies aplikace), admin ho může vypnout.
- Soubory a obrázky: nahrání na `/notes/nodes/:id/files`, kontrola typu podle obsahu, v dokumentu jen id souboru.

## 4. Vlastnosti (D-062, D-063)
- Panel v hlavičce poznámky: systémové řádky (vytvořeno, změněno, autor, umístění, slova, zpětné odkazy) a vlastní vlastnosti. Typy: text, číslo, datum, zaškrtnutí, výběr, štítky, URL, osoba, odkaz na poznámku.
- Hodnoty jsou v Yjs mapě `props` pod id definice, server je ověřuje (`cleanProps`) do `note_docs.props`. Sdílený uživatel vidí jen vlastnosti, které poznámka má.
- **Správa v nastavení** (nové): definice vlastní uživatel; rozsah „všechny moje kolekce“ nebo vybrané; hodnoty výběru mají jméno a volitelnou barvu (míchátko: paleta, odstín, sytost, světlost) a štítky se barví při `colored`; přejmenování hodnoty se přepíše ve všech poznámkách (`was` v PATCH); změna typu jen na slučitelný; výchozí hodnota (`@today`, `@author`) se použije u nové poznámky, klient ji doplní po vytvoření (na webu `notes.fresh`).
- Nastavení má sekce Obecné, Úkoly, Poznámky. Na Androidu patří vlastnosti do stejné obrazovky nastavení, ne do menu kolekce.
- Editor ukládá celý koncept najednou, nevolá API po jednotlivých polích.

## 5. Odkazy a zmínky
- `[[` odkaz na poznámku, `@` zmínka člověka (dostane upozornění), zpětné odkazy ve vlastnostech, seznam „Zmínky“ (`GET /notes/mentions`).

## 6. Úkol z textu (D-058)
- Příkaz „úkol z řádku“ vytvoří úkol ve vybraném seznamu (běžný sync úkolů) a řádek se změní na odkaz `taskRef` s kolečkem stavu. Čtenář bez přístupu k seznamu vidí jen název a hotovo (`GET /notes/nodes/:id/tasks`), neodškrtne.
- Hover „Převést na úkol“ na webu je na dotyku dlouhý stisk řádku nebo položka v menu.

## 7. Historie, komentáře, šablony
- Historie: snímky (automatické, ruční max 50, před obnovením), náhled a obnovení; obnovení jde živým dokumentem.
- Komentáře: kotva vybraného textu (relativní pozice Yjs uložená na serveru), jedna úroveň odpovědí, vyřešení, komentovat smí i čtenář.
- Šablony: příznak na poznámce, „Nová z šablony“ (`/instantiate`) doplní `{{datum}}` a `{{název}}`.

## 8. Sdílení a veřejné odkazy (D-061)
- Sdílení kolekce nebo jedné poznámky (editor, čtenář), bez pozvánek; efektivní role je vyšší z kolekce a poznámky.
- Veřejný odkaz `/p/<token>` s volitelným heslem a platností, jen ke čtení, odvolatelný; server drží jen hash tokenu. Android jen vytváří a odvolává odkazy a otevírá je v prohlížeči.

## 9. Hledání, import, export
- Globální hledání ⌘K přes úkoly i poznámky (rozsah „všude“ nebo „v této kolekci“), zvýraznění shod bez ohledu na diakritiku. Na Androidu jedno hledací pole nad oběma moduly; poznámky přes `GET /notes/search`.
- Přepínač modulů Úkoly / Poznámky s popisky.
- Export poznámky, složky a kolekce do Markdownu (ZIP se soubory), import `.md` a ZIPu včetně Obsidianu. Na Androidu přes systémový výběr a sdílení souboru.

## 10. Vzhled
- Řídit se designovým artefaktem (stránky Poznámky a Poznámky mobil), ikony jen Tabler (D-046), barvy z dynamického schématu (D-027). Barvy kolekcí a vlastností jsou data uživatele, ne téma.
- Animace: popover, menu a okna 150 až 250 ms ease-out, bez animace u akcí z klávesnice a u hledání otevíraného často.

## Doporučené pořadí (k potvrzení)
1. Rozhodnout Yjs na Androidu (viz oddíl 1); live edit je v první verzi povinný.
2. Strom, koš, kolekce a role (REST, bez Yjs).
3. Čtení poznámky, vlastnosti jen k zobrazení, veřejné odkazy.
4. Editace v reálném čase, soubory, odkazy a zmínky.
5. Úkol z textu, historie, komentáře, šablony, správa vlastností, import a export.
