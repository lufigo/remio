# remio – poznámky

Rozhodnutí jsou v [decisions.md](decisions.md) (D-054 až D-060). Tady je plán 1. etapy (návrh, ke schválení).

## Rozsah etapy 1
Kolekce, vnořené složky, poznámky, editor se slash menu, živá úprava, obrázky a přílohy, hledání, koš.
Sdílení je až etapa 2, takže živá úprava zatím funguje jen mezi vlastními zařízeními a okny.

Bloky editoru: nadpisy, odrážky, číslování, zaškrtávací seznam, tabulka, odkaz, obrázek, příloha, kód, citát, oddělovač, upozornění, rozbalovací sekce, emoji přes `:`.

## Technický návrh
- **Editor a slučování:** Tiptap (jen MIT balíčky), Yjs, Hocuspocus uvnitř stávajícího serveru na `/api/v1/notes/ws`. Jeden proces, bez Redisu.
- **Strom (kolekce, složky, poznámky):** obyčejné REST API, ne `/sync`. Sync engine stojí na seznamech úkolů. Změny ohlásí stávající SSE. Offline sync stromu pro nativní klienty se doplní s nimi.
- **Tabulky:**
  - `note_collections` (vlastník, název, barva, ikona, pozice, `deleted_at`)
  - `note_members` (kolekce, uživatel, `owner`/`editor`/`viewer`; v etapě 1 jen vlastník)
  - `note_nodes` (kolekce, rodič, `folder`/`note`, název, ikona, pozice, `deleted_at`)
  - `note_docs` (poznámka, stav Yjs `bytea`, prostý text pro hledání)
  - `note_files` (poznámka, jméno, typ, velikost, klíč souboru)
- **Oprávnění:** jediná funkce `noteAccess(user, node)`, přes kterou jde REST, WebSocket i soubory. Cizí dostane 404. Etapa 2 rozšíří jen ji.
- **Hledání:** Postgres fulltext, konfigurace `simple` + `unaccent`, hledání po začátcích slov (český stemmer Postgres nemá).

## API (krok 2)
Vše pod `/api/v1`, mimo `/sync`.
- `GET /notes/tree` (živé kolekce a uzly s rolí), `GET /notes/trash` (jen to, co jde samostatně obnovit).
- `POST /notes/collections`, `PATCH|DELETE /notes/collections/{id}`, `POST …/restore` (jen vlastník).
- `POST /notes/nodes`, `PATCH|DELETE /notes/nodes/{id}`, `POST …/restore` (vlastník a editor).
- ID a `position` (fractional index) dodává klient. Chyby 409: `cycle`, `bad_parent`, `trashed`, `parent_trashed`, `conflict`.
- Smazání složky skryje celý podstrom, řádky pod ní se nemění. Dřív smazané položky po obnově složky zůstávají v koši.
- Přesun do jiné kolekce smí jen vlastník původní kolekce.
- Po změně dostanou otevřená okna členů SSE událost `notes` (bez tichého push).

## Obsah poznámky (krok 3)
- `GET /api/v1/notes/ws` (WebSocket, protokol Hocuspocus). Název dokumentu je ID poznámky. Připojí jen ten, kdo ji vidí podle `noteAccess`: cizí, složka, poznámka v koši a neexistující ID dostanou odmítnutí. Čtenář dokument dostane, ale jeho zápisy se zahazují.
- Stav Yjs (`note_docs.state`) a prostý text pro hledání (`note_docs.text`) se ukládají po 2 s klidu (nejpozději po 10 s) a hned, když odejde poslední klient. Dokument se načítá z databáze.
- Poznámka přesunutá do koše odpojí už otevřená spojení až při jejich zavření, zatím se nevynucuje. Stejně tak změna členství (etapa 2).
- Stav poznámky nemá horní mez velikosti (komentář `shortcut` v `ws.ts`).

## Kroky
Každý krok končí zelenými testy.

1. **Ověření editoru a spojení (zkouška):** Tiptap ve Svelte 5, dvě okna píšou do jedné poznámky přes Hocuspocus, vše pod stávající CSP, `pnpm build` v Dockeru. Zjistit přírůstek velikosti webu.
2. **Server – strom:** migrace, `noteAccess`, CRUD, přesun (zákaz přesunu složky do sebe), koš a obnova, SSE. Testy včetně přístupu cizího uživatele.
3. **Server – obsah:** WebSocket, ukládání stavu a prostého textu, testy sloučení dvou klientů a restartu serveru.
4. **Web – kostra (hotovo):** přepínač v hlavičce Remio, trasy `#/notes/…`, strom v panelu, kontextové menu, přetahování, koš s Vrátit, cs/en. Editor se načítá líně, úkoly se nezpomalí.
5. **Web – editor (hotovo, bez obrázků a souborů):** slash menu a všechny bloky, kurzory, stav uložení, mobilní zobrazení.
6. **Soubory (hotovo):** nahrání, obrázky v textu, přílohy ke stažení.
7. **Hledání (hotovo), export, úklid:** vyhledávání, poznámky v exportu dat, mazání po 30 dnech, dokumentace a `api/openapi.yaml`.

## Výsledek kroku 1 (2026-12-08, větev `notes-spike`)
- Tiptap 3 a Hocuspocus 4 (MIT) ve Svelte 5 fungují: dvě okna sdílí text, kurzor i výběr, bez porušení CSP.
- Zvýraznění cizího výběru musí jít přes třídy (výchozí `style` atribut CSP blokuje).
- Web pro úkoly narostl o 1 kB (gzip), editor je samostatný balík 170 kB (gzip) načítaný až na vyžádání.
- Zkušební trasa `#/notes-spike` drží dokumenty jen v paměti. **Nesmí se nasadit**, nahradí ji kroky 3 a 4.
- Opravená chyba i dnešního webu: dvě okna jednoho prohlížeče si přebírala SSE spojení, obnovovala přihlášení a odhlásila se.

## Na co si dát pozor
- **Úklid po 30 dnech (krok 7):** musí mazat i uzly v koši a jejich `note_docs`, uložení dokumentu smazané poznámky už se ošetřuje (FK).
- **Úklid souborů:** `sweepOrphans` maže soubory, které nezná z tabulky `attachments`. Soubory poznámek zůstanou v `/data/attachments` (kvůli zálohám), takže musí číst i `note_files`, jinak je po dni smaže. Povinný test.
- **WebSocket:** cookie se posílá při navázání a CSRF hlavičku poslat nejde, proto povinná kontrola `Origin`. Spojení se musí zavřít při odhlášení, blokaci a vypršení tokenu.
- **CSP:** `style-src 'self'` blokuje vložené styly. Tiptap `injectCSS: false`, vlastní vykreslení kurzorů. CSP se neuvolňuje.
- **Obrázky:** dnešní přílohy se vždy stahují. Inline jen PNG, JPEG, GIF a WebP ověřené podle obsahu, nikdy SVG.
- **Nasazení:** v Nginx Proxy Manageru zapnout Websockets Support.

## Krok 4 – výsledek (web, kostra)
- `web/src/lib/notes.svelte.ts` (store: strom, koš, přesuny, ukládání názvu po pauze 500 ms), `notes-tree.ts` (čisté pomocné funkce), `NotesTree`, `NoteView`, `NotesTrash`, přepínač modulů je v `.brand` v `Sidebar.svelte`. Trasy `#/notes`, `#/notes/<id>`, `#/notes/trash`; přepnutí modulu vrací tam, kde uživatel v modulu skončil.
- Strom se načítá celý (`/notes/tree`) a po SSE události `notes` znovu; rozepsaný název přežije načtení.
- Přetahování: výška řádku určuje před / dovnitř / za; klávesnice Alt + šipka. Mazání bez potvrzení, Vrátit v hlášce, v koši Obnovit.
- Editor je zatím spike (StarterKit + kurzory), načítá se líně (samostatný chunk ~540 kB).
- `api()` bere prázdné tělo (201) jako `null`.
- Ověřeno v prohlížeči proti lokálnímu serveru: kolekce, složka, poznámka, živé ukládání, přetažení, smazání a Vrátit, přepínač. Koš poznámek a mobilní rozložení jen v testech/nezkoušeno.

## Krok 5 – výsledek (web, editor)
- `web/src/components/notes/`: `Editor.svelte` (Tiptap + Yjs, stav „Synchronizováno“), `extensions.ts` (callout, slash menu `COMMANDS`, výběr emoji po `:`), `popup.ts` (společný DOM výběr u kurzoru, polohováno přes CSSOM kvůli CSP).
- Bloky: text, nadpisy 1–3, odrážky, číslování, úkoly, citace, kód se zvýrazněním (lowlight, třídy `hljs-*`), oddělovač, tabulka, upozornění a varování (callout), sbalitelný blok. Odkaz je ze StarterKitu. Obrázky a soubory přijdou v kroku 6, vložení z webu ve 3. etapě.
- Chunk editoru má ~1,3 MB (emoji data a lowlight `common`), načítá se líně až při otevření poznámky. Případně zúžit na pár jazyků.
- Ověřeno v prohlížeči: `/` menu, tabulka, callout, sbalení, kód, emoji. Kontextová plovoucí lišta nástrojů (tučné, odkaz) a mobil zatím nejsou; tučné a kurzíva fungují zkratkami.

## Krok 6 – výsledek (soubory)
- Server `modules/notes/files.ts`: `POST /api/v1/notes/nodes/:id/files?name=…` (tělo `application/octet-stream`, limit `MAX_ATTACHMENT_BYTES`, jen vlastník a editor, ne do koše) vrací `{id,name,kind,size}`; `GET /api/v1/notes/files/:id` čte každý člen kolekce, cizí a koš dostanou 404. Tabulka `note_files` (migrace 0005), bajty v `DATA_DIR/attachments/notes/<id>`. Route se registruje po `attachmentRoutes` (sdílí jeho parser).
- Obrázek se pozná podle prvních bajtů (PNG, JPEG, GIF, WebP), typ od klienta se ignoruje. SVG a vše ostatní je příloha ke stažení (`application/octet-stream`, `attachment`, CSP `sandbox`). Inline obrázek se vrací s pravým typem.
- `sweepOrphans` zná i `note_files`. Po smazání poznámky (kaskáda řádku) soubor zmizí nejpozději další den po úklidu. Test to hlídá.
- Web: slash `/obrázek` a `/soubor`, vložení ze schránky a přetažení souboru do editoru; obrázek je uzel `image` s `src` na API, příloha uzel `attachment`. Chyby (prázdný, nad 25 MB, plný disk) hlásí hláška.
- Zatím ne: kvóta na uživatele, miniatury, odstranění souboru z disku při smazání uzlu obrázku (zůstane do 30denního úklidu poznámky).

## Krok 7 – výsledek (hledání, export, úklid)
- `GET /api/v1/notes/search?q=`: Postgres fulltext, konfigurace `simple` + `unaccent` (migrace 0006 zakládá rozšíření), slova podle začátku, výsledky s názvem před textem, jen živé poznámky uživatele (smazaná složka skryje podstrom). Bez indexu, prochází poznámky uživatele (komentář `shortcut:` v kódu, index až u tisíců poznámek). Web: pole v panelu, 250 ms pauza, starší odpověď nepřebije novější.
- Úklid (`runCleanup`): po 30 dnech maže kolekce a uzly z koše s vnořeným obsahem (kaskáda smaže dokumenty a řádky souborů), bajty souborů maže hned, zbytek `sweepOrphans`.
- Export dat (`/me/export`, `/admin/export`): `note_collections`, `note_nodes` (u poznámek `text`), `note_files` a soubory v `notes-files/<id>/` ve ZIP; bez smazaných a bez podstromu smazané složky.
- `api/openapi.yaml` má cesty a schémata poznámek (WebSocket `/notes/ws` je popsán jen v textu).
- Testy: server 116, web 64.
- Před nasazením: migrace 0003–0006 poběží při startu serveru; NPM potřebuje Websockets Support; zkušební trasa je pryč. Nic z poznámek zatím není nasazené ani commitnuté.
