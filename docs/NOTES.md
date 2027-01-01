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
- Otevřená spojení se po změně přístupu znovu ověří (etapa 2, krok 2), viz níže.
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

# Etapa 2 – sdílení a veřejné odkazy (plán, schváleno 2026-12-09, D-061)

Navazuje na etapu 1 (D-056, D-060). Cíl: poznámky dělat s dalšími lidmi na instanci a vystavit je ven jen ke čtení.

## Rozsah
- Sdílení **kolekce** (všechny složky a poznámky v ní) a **jednotlivé poznámky** s uživateli instance, role „upravuje“ a „jen čte“.
- **Veřejný odkaz** na poznámku nebo složku (se podstromem), jen ke čtení, volitelně heslo a konec platnosti.
- Správa: členové a odkazy v dialogu Sdílet, „Sdíleno se mnou“ v panelu, opuštění sdílení, vypnutí a přehled veřejných odkazů pro admina.
- Mimo etapu: sdílení složky samostatně (sdílí se kolekce nebo poznámka), předání vlastnictví, úpravy bez účtu, anonymní komentáře.

## Návrh (k potvrzení)
- **Role.** Kolekce: `owner` / `editor` / `viewer` (tabulka `note_members` už existuje). Jednotlivá poznámka: nová `note_shares` (poznámka, uživatel, `editor` / `viewer`). Efektivní role = vyšší z role v kolekci a role na poznámce. Vše dál rozhoduje jediná `noteAccess` (REST, WebSocket i soubory), proto se mění jen ona a cizí dál dostane 404.
- **Pozvání** jen uživatele s účtem, bez potvrzení druhé strany (jako u seznamů úkolů). Členy spravuje jen vlastník kolekce, poznámku nasdílí vlastník a editor kolekce. Vlastník kolekce z ní odejít nemůže, ostatní ano.
- **Veřejné odkazy** (`note_links`: uzel, hash tokenu, hash hesla, konec platnosti, autor, zrušení). Token 32 náhodných bajtů, v databázi jen jeho SHA-256, adresa `/p/<token>`. Heslo scrypt. Neplatný, zrušený, prošlý i neexistující odkaz vrací stejné 404. Po zadání hesla krátká podepsaná cookie jen pro ten odkaz. Omezení počtu pokusů a požadavků.
- **Čtení bez přihlášení.** Server z uloženého stavu Yjs vyrobí JSON dokumentu a veřejná stránka ho vykreslí jen pro čtení (bez WebSocketu, bez kurzorů, obnova při načtení a po 30 s). Veřejné soubory a obrázky jdou jen přes odkaz a jen pro poznámky v jeho dosahu. Stránky mají `noindex`, `no-referrer` a stávající CSP.
- **Kdo smí odkaz vytvořit:** vlastník a editor kolekce. Nasdílený uživatel jednotlivé poznámky ne (D-060). Zrušit ho smí autor, vlastník kolekce a admin.
- **Admin:** přepínač „veřejné odkazy povoleny“ (výchozí zapnuto), po vypnutí vrací všechny veřejné adresy 404 a nové jdou jen odmítnout; přehled odkazů (autor, cíl, vytvořeno, platnost, heslo ano/ne) se zrušením.
- **Živé spojení.** Při změně členství, role, nasdílení nebo smazání se WebSocket spojení dotčeného uživatele zavře a při připojení se přístup vyhodnotí znovu (opravuje i dnešní mezeru z kroku 3).
- **Strom a hledání.** `/notes/tree` vrací navíc `shared` (nasdílené poznámky s cestou a rolí). Hledání a export zahrnou i sdílené.

## Kroky
Každý krok končí zelenými testy.

1. **Server – přístup (hotovo):** migrace `note_shares`, rozšířené `noteAccess`, API členů kolekce (výpis, přidání, změna role, odebrání, odchod) a sdílení poznámky. Testy: matice cizí / čtenář / editor / vlastník na všech cestách, nejvyšší role vyhrává, odchod.
2. **Server – živé spojení a obsah (hotovo):** zavírání WebSocketů při změně přístupu, strom (`shared`), hledání, export a SSE pro dotčené.
3. **Web – sdílení (hotovo):** dialog Sdílet (hledání uživatele, seznam členů, změna role, odebrání), sekce „Sdíleno se mnou“, režim jen pro čtení (editor bez úprav, skryté akce), opuštění sdílení.
4. **Server – veřejné odkazy (hotovo):** tabulka, vytvoření a zrušení, heslo a platnost, veřejné čtení poznámky i složky, soubory přes odkaz, omezení počtu požadavků, přepínač pro admina. Testy hlavně bezpečnosti: stejná chyba pro vše neplatné, žádný únik mimo podstrom, heslo, vypnutí, zrušení, prošlost.
5. **Web – veřejná stránka (hotovo):** cesta `/p/<token>` mimo přihlášení, vykreslení jen pro čtení, výzva k heslu, navigace ve složce; správa odkazů v dialogu Sdílet (kopírovat, heslo, platnost, zrušit).
6. **Administrace (hotovo):** přehled odkazů a přepínač.
7. **Dokumentace a ověření (hotovo):** `docs/NOTES.md`, OpenAPI, zkouška ve dvou prohlížečích pod dvěma účty (změna role za běhu), zkouška odkazu v anonymním okně.

## Otázky (rozhodnuto 2026-12-09, podle doporučení)
1. **Veřejná stránka živě, nebo snímek?** Doporučuji aktuální obsah (obnova při načtení a po 30 s); snímek by se musel ručně obnovovat.
2. **Smí editor kolekce zvát další lidi?** Doporučuji jen vlastníka, editor smí vytvořit veřejný odkaz (D-056), ale nezve.
3. **Sdílení jednotlivé poznámky uvnitř cizí kolekce:** smí ho i editor kolekce, nebo jen vlastník? Doporučuji i editor.
4. **Veřejný odkaz na složku vs. na poznámku uvnitř ní:** oba jsou nezávislé, zrušení jednoho druhý neovlivní.
5. **Přepnutí kolekce na sdílenou:** nová kolekce zůstává soukromá (D-060), členy přidá vlastník dialogem, bez dalšího potvrzení.

## Rizika
- Veřejné stránky jsou první neověřená plocha serveru: nový modul, vlastní omezení požadavků, nízké riziko úniku jen pokud celá cesta čtení projde jednou kontrolou rozsahu odkazu. Před vydáním projít `security-audit`.
- Heslo k odkazu chrání před náhodným otevřením, ne před tím, kdo má odkaz i heslo; kopii nejde odvolat, jen odkaz zrušit.
- Odebraný člen zná obsah, který už viděl; mazání uložené kopie na klientech nejde zajistit.

## Etapa 2, krok 1 – výsledek (server, přístup)
- `noteAccess` vrací `role` (efektivní, vyšší z členství a sdílení poznámky, řídí obsah: WebSocket, soubory) i `memberRole` (jen členství, řídí strom). `needMember` pro vytváření, přejmenování, přesun a mazání: uživatel se sdílenou poznámkou dostane 403, strom nevidí a nezakládá.
- Migrace 0007 (`note_shares`). Nový modul `modules/notes/sharing.ts`:
  - `GET /notes/collections/{id}/members` (člen), `PUT|DELETE …/members/{userId}` (vlastník; `PUT` přidá nebo změní roli `editor` / `viewer`, bez potvrzení; odejít smí každý kromě vlastníka, vlastník zůstává, 409 `owner`).
  - `GET /notes/nodes/{id}/shares`, `PUT|DELETE …/shares/{userId}` (vlastník a editor kolekce; jen poznámky, 409 `not_a_note`, `trashed`, `already_member`; sdílení si smí zrušit i sdílený sám).
  - Neznámý nebo blokovaný uživatel 404. Po změně dostanou dotčení SSE `notes`; háček `onAccessChanged` je připravený pro zavírání WebSocketů (krok 2).
- Ještě není: strom, hledání a export pro sdílené poznámky a zavírání otevřených spojení (krok 2). Server 122 testů.

## Etapa 2, krok 2 – výsledek (server, živé spojení a obsah)
- `ws.ts` drží `liveAccess().revalidate()`. Po smazání uzlu nebo kolekce, přesunu mimo kolekci a každé změně členů nebo sdílení projde všechna otevřená spojení, znovu zavolá `noteAccess` a spojení, které přišlo o poznámku, má poznámku v koši nebo změnilo čtení na zápis (nebo naopak), zavře. Prohlížeč se připojí znovu a `onConnect` rozhodne nově (čtenář dostane režim jen pro čtení). Při chybě databáze spojení zůstane a ověří se při další změně. Klient u zavření dostane kód 1000, ne 4003 (protokol Hocuspocus kód neposílá).
- `GET /notes/tree` vrací navíc `shared` (poznámky sdílené jednotlivě, mimo koš, bez těch, které uživatel vidí jako člen): `id, title, icon, role, shared_by, updated_at`. Cestu ani název kolekce neprozrazuje.
- Hledání najde i sdílené poznámky, export dat je přidá samostatně (`note_nodes` s `collection_id: null`).
- Testy: server 125 (odpojení při změně a odebrání sdílení, odebrání člena, koš, strom, hledání, export).
- Ještě neplatí: webová část (dialog Sdílet, „Sdíleno se mnou“, režim jen pro čtení) je krok 3.

## Etapa 2, krok 3 – výsledek (web)
- `NotesShare.svelte`: panel Sdílení kolekce nebo poznámky (členové s rolí Upravuje/Jen čte, odebrání, pozvání hledáním uživatele bez potvrzení pozvaného, Opustit). Otevírá se z menu kolekce a poznámky a z tlačítka v hlavičce poznámky.
- Strom má sekci „Sdíleno se mnou“ (`shared` z `/notes/tree`); sdílená poznámka se otevře bez okolí, hlavička říká, kdo ji sdílí. Store: `notes.access` (edit/tree), `currentShared`, `openShare`, `setPerson`, `removePerson`, `leave`.
- Čtenář má editor jen pro čtení, editor sdílené poznámky smí psát, ne měnit název. Ověřeno v prohlížeči (Alice sdílí Bobovi, Bob vidí sekci a může psát). Web testy 67.
- Dodatek: `@types/node@22` ve web devDependencies kvůli svelte-check; ruční odpojení čtenáře po změně role v prohlížeči neověřeno.

## Etapa 2, krok 4 – výsledek (server, veřejné odkazy)
- Tabulky `note_links` (hash tokenu, hash hesla scrypt, platnost, zrušení) a `app_settings` (přepínač `public_links`). Soubor `modules/notes/links.ts`.
- Správa (přihlášený): `GET|POST /notes/nodes/{id}/links` (vlastník a editor kolekce, ne nasdílený uživatel; token se vrátí jen při vytvoření), `DELETE /notes/links/{id}` (autor, vlastník kolekce, admin). Admin: `GET /admin/note-links`, `PUT /admin/note-links/enabled`, `DELETE /admin/note-links/{id}`.
- Veřejné čtení bez účtu pod `/api/v1/public/notes/{token}`: obsah (poznámka s JSON dokumentem z Yjs, složka se seznamem podstromu), `/nodes/{id}`, `/files/{id}`, `POST /unlock` (heslo, cookie jen pro ten odkaz, 8 h, `Strict`, `HttpOnly`). Hlavičky `no-store`, `no-referrer`, `noindex`; soubory v sandboxu.
- Neznámý, špatně tvarovaný, zrušený, prošlý, vypnutý, v koši i blokovaný autor dávají stejné 404 (jen příliš dlouhý token vrátí 404 z routeru). Odkaz s heslem bez cookie vrací 401 jen pro skutečný živý odkaz.
- Omezení: unlock `AUTH_RATE_LIMIT_MAX`/min na adresu, čtení 6×, soubory 12× (komentář `shortcut`: bez zámku na odkaz).
- Testy: 134 na serveru (9 nových: tajnost tokenu, jednotné 404, přepínač, heslo a cookie, limit, podstrom a soubory, role, koš a blokace).

## Etapa 2, krok 5 – výsledek (web, veřejná stránka)
- `main.ts` rozliší `/p/<token>` a připojí `PublicPage.svelte` místo aplikace (bez store, bez přihlášení). Server pro tuto adresu vrací `index.html` (`setNotFoundHandler`, `no-referrer`, `noindex`, `no-store`).
- Stránka: výzva k heslu (cookie jen pro ten odkaz), poznámka nebo složka se stromem vlevo, jen ke čtení, obnova po 30 s (editor se přestaví jen při změně obsahu), hláška „Tento odkaz nefunguje“ pro vše neplatné. Vykresluje se stejným lazy `Editor.svelte` s `doc` (bez spojení, kurzorů a slash menu), soubory a obrázky jdou přes adresu odkazu.
- Dialog Sdílet: sekce Veřejný odkaz u poznámky a složky (složka má jen odkaz, bez členů): vytvoření s heslem a datem, adresa se ukáže jen jednou s tlačítkem Kopírovat, seznam aktivních odkazů se zrušením. Vidí ji vlastník a editor kolekce, ne nasdílený uživatel.
- Ověřeno v prohlížeči: odkaz na složku s heslem (špatné heslo, správné heslo, strom, text), zrušení → „nefunguje“. Web testy 67, bez chyb CSP. Chybí web test samotné stránky (jen ruční zkouška).

## Etapa 2, krok 6 – výsledek (administrace)
- Nová stránka `#/admin/links` (`admin/Links.svelte`): přepínač „Veřejné odkazy jsou povoleny“ a tabulka aktivních odkazů (cíl a kolekce, autor, vytvořeno, platnost, heslo ano/ne) se zrušením po potvrzení. Používá API z kroku 4. Ověřeno v prohlížeči (přehled, vypnutí). Web testy 67.

## Etapa 2, krok 7 – výsledek (dokumentace a ověření)
- `api/openapi.yaml`: členové kolekce, sdílení poznámky, správa odkazů, veřejné čtení (`/public/notes/{token}…`, bez přihlášení), admin přehled a přepínač, pole `shared` ve stromu. Soubor se dá načíst a všechny odkazy `$ref` se najdou (51 cest).
- Ověřeno v prohlížeči: sdílení dvěma účty (role, Sdíleno se mnou, psaní), odkaz na složku s heslem a jeho zrušení, přepínač v administraci. Testy: server 134, web 67.
- **Před vydáním:** spustit `security-audit` nad veřejnými odkazy (tokeny, heslo, 404, limity, soubory), v NPM povolit Websockets a u `/p/` nic nekešovat. Zkouška změny role za běhu ve dvou oknech zatím jen v testech serveru.
- Etapa 2 je tím kompletní na větvi `notes-spike`, necommitnuto.

## Etapa 2 – oprava nálezů bezpečnostní kontroly (2026-12-09)
1. Token odkazu už není v logu serveru (`logUrl` v `app.ts`); v NPM navíc vypnout logování cest `/p/*` nebo je maskovat.
2. Příloha i obrázek smí mít v adrese jen UUID souboru, jinak se nevykreslí (`extensions.ts`, `Editor.svelte`).
3. Veřejné čtení drží JSON dokumentu v paměti do dalšího uložení poznámky (`updated_at`), složka ukáže nejvýš 2000 položek.
4. Odkazy editora se zruší, když je odebrán nebo se stane čtenářem, a když se uzel přesune do kolekce, kde jeho autor nesmí sdílet (`revokeLinksOf`, `revokeLinksAfterMove`).
5. Heslo odkazu: po 10 špatných pokusech se odkaz na 15 minut zamkne (429) bez ohledu na adresu; počítadlo je v paměti. Po nasazení ověřit `TRUST_PROXY` (adresa proxy před serverem).
- Testy: server 138, web 67.

---

# Etapa 3 – vlastnosti, historie, odkazy, komentáře a další (plán, schváleno 2026-12-09, D-062)

Navazuje na etapu 2 (D-057, D-058, D-059). Cíl: z poznámek udělat pracovní znalostní bázi. Nově je v zadání **panel vlastností v hlavičce poznámky** (jako v Obsidianu nebo Anytype): podrobnosti o poznámce a vlastní vlastnosti, které si uživatel přidává sám.

## Rozsah
1. **Vlastnosti v hlavičce** (nové): sbalitelný panel pod názvem. Systémové řádky (jen ke čtení): vytvořeno, změněno, vytvořil, kolekce a cesta, zpětné odkazy, počet slov. Vlastní řádky: uživatel přidá „+ Přidat vlastnost“, vybere existující z kolekce nebo založí novou (název a typ).
2. **Historie verzí:** automatické a ruční snímky, náhled, obnovení.
3. **Odkazy mezi poznámkami a zpětné odkazy:** `[[` vloží odkaz na poznámku, zpětné odkazy se ukážou ve vlastnostech. Zmínky uživatelů `@`.
4. **Komentáře** k označenému textu, vlákna, vyřešeno.
5. **Šablony** poznámek.
6. **Úkol z textu** (D-058).
7. **Markdown:** import a export poznámky, složky a kolekce, vlastnosti jako YAML hlavička (kompatibilní s Obsidianem).
8. **Vložení webu** (iframe) do poznámky.
- Mimo etapu: pohled kolekce jako tabulka a filtrování podle vlastností, přehledy a vzorce, diagramy, e-mailová upozornění na zmínky a komentáře, komentáře na veřejné stránce.

## Vlastnosti (návrh)
- **Typy:** text, číslo, datum, zaškrtnutí, výběr jedné hodnoty, výběr více hodnot (štítky), odkaz (URL), uživatel (člen kolekce), odkaz na poznámku. Štítky jsou jen výběr více hodnot.
- **Definice patří kolekci** (`note_property_defs`: id, kolekce, název, typ, možnosti výběru, pořadí). Název je v kolekci jedinečný, typ po vzniku nejde změnit (jen smazat a založit znovu). Nejvýš 50 definic na kolekci. Definice zakládá, přejmenovává a maže vlastník a editor kolekce, smazání ukáže počet dotčených poznámek a vyžaduje potvrzení (hodnoty zmizí).
- **Hodnoty jsou v dokumentu poznámky** (Yjs mapa `props`, klíč je id definice), takže se slučují a synchronizují jako text, jdou do historie verzí a do exportu. Server je při ukládání kopíruje do sloupce `note_docs.props` (jsonb) kvůli hledání a pozdějšímu filtrování. Text hodnoty je max. 2000 znaků.
- **Oprávnění:** hodnoty mění vlastník a editor, čtenář je vidí. Nasdílená jednotlivá poznámka ukáže hodnoty a názvy a typy svých vlastností, ne celou sadu kolekce. Veřejná stránka vlastnosti neukazuje.
- **Systémové řádky** vrací server (`GET /notes/nodes/{id}/info`): vytvořeno, změněno, autor, cesta, zpětné odkazy (jen ty poznámky, které volající smí vidět), slova. Řádky jsou pořád stejné, nejdou skrýt ani smazat, celý panel jde sbalit (volba se pamatuje na zařízení).
- **UI:** řádek = ikona typu, název, hodnota upravitelná na místě, křížek vymaže hodnotu. Pořadí řádků jde přetáhnout (pořadí definic je společné kolekci). Hledání najde i textové hodnoty.
- **Markdown:** vlastnosti jdou do YAML hlavičky (`---`), při importu se podle názvu spárují s definicemi kolekce, chybějící se založí (jen vlastník a editor), neznámý typ se uloží jako text.

## Další návrhy
- **Historie:** tabulka `note_versions` (poznámka, plný stav Yjs, text, název, čas, důvod `auto`/`manual`). Automaticky nejvýš jednou za 10 minut při úpravách a když odejde poslední klient. Uchování: vše 24 hodin, pak jedna denně 30 dní, pak jedna týdně rok. Obnovení vloží starou verzi do živého dokumentu (předtím se uloží snímek aktuální), takže si všichni připojení klienti změnu přečtou. Čtení historie smí každý, kdo poznámku vidí, obnovit smí editor.
- **Odkazy a zmínky:** uzly `noteLink` (id poznámky, název se bere živě) a `mention` (id uživatele). Server je při ukládání čte z dokumentu do tabulky `note_refs` (z, na, druh). Zpětné odkazy ukazují jen poznámky, které volající smí vidět. Na veřejné stránce je odkaz prostý text. Zmínka dá uživateli položku v novém seznamu „Zmínky“ a hlášku přes SSE (ne tichý push).
- **Komentáře:** značka `comment` v textu nese id vlákna (přežije úpravy a slučování), samotné komentáře jsou v tabulce `note_comments` (vlákno, rodič, autor, text, vyřešeno). Komentovat smí každý, kdo poznámku vidí včetně čtenáře (návrh, viz otázky), smazat vlastní komentář autor, kterýkoli vlastník kolekce. Změny rozesílá SSE událost `notes`.
- **Šablony:** příznak `is_template` na poznámce, v kolekci sekce „Šablony“, „Nová z šablony“ v menu plus. Kopie zkopíruje obsah, vlastnosti a soubory (soubory se duplikují, aby smazání šablony nezlomilo kopie). Zástupné `{{datum}}` a `{{název}}` se dosadí při vytvoření.
- **Úkol z textu (D-058):** příkaz „Udělat z toho úkol“ vybere seznam, založí úkol přes stávající sync a řádek se změní na uzel `taskRef` (id úkolu, text zůstává v poznámce). Stav splnění je společný. Kdo nemá přístup do seznamu, vidí text a stav, ne termín ani seznam, a nezaškrtne. Endpoint `GET /notes/nodes/{id}/tasks` vrací pro uživatele mimo seznam jen `{task_id, done}`, jen pro úkoly odkazované v poznámce, kterou smí číst. Odkaz se počítá, jen když ho do poznámky vložil člověk, který je teď členem seznamu úkolu: server si při změně dokumentu přes WebSocket zapíše do `note_task_links`, kdo nový `taskRef` poslal. Samotné id úkolu v dokumentu nic neprozradí. Duplikát a poznámka ze šablony převezmou záznamy originálu.
- **Markdown:** export jedné poznámky (`.md`), složky a kolekce (ZIP se stromem, přílohy v podsložce, relativní odkazy). Import `.md` a ZIP do vybrané složky. Převodník z dokumentu do Markdownu je jediný, na serveru (`docJson` už existuje), import parsuje klient v líně načteném balíku editoru. Knihovnu a podobu převodu potvrdí zkouška v kroku 1.
- **Vložení webu:** uzel `embed` (jen `https`, bez IP adres a jmen bez tečky, `sandbox`, `referrerpolicy="no-referrer"`, `loading="lazy"`), slash `/vložit stránku`. CSP dostane `frame-src https:`, což je nové uvolnění, proto admin přepínač „vkládání webu“ (výchozí zapnuto, vypnuté ukáže jen odkaz). Stránky zakazující vložení se ukážou jako odkaz k otevření v nové záložce.

## Bezpečnost a rizika
- Hodnoty vlastností, komentáře a názvy odkazů jsou vstup od uživatele: vykreslují se jen jako text, nikdy `{@html}`.
- Zpětné odkazy, zmínky a hlášky nesmí prozradit název nebo existenci poznámky, kterou volající nesmí číst (vždy přes `noteAccess`).
- Historie a Markdown export drží stejnou kontrolu přístupu jako obsah; obnovení z historie projde přes `noteAccess` jako zápis.
- Vložení webu je největší nová plocha: kontrola adresy, sandbox, žádné cookies ani referrer a přepínač pro admina. Před vydáním znovu `security-audit`.
- Úložiště: snímky historie rostou, proto retence a strop velikosti na poznámku.

## Kroky
Každý krok končí zelenými testy.
1. **Zkouška:** knihovna pro Markdown (např. `@tiptap/markdown`) a podoba převodu, Yjs mapa `props` se serverovým výtahem, obnovení verze do živého dokumentu přes přímé spojení Hocuspocus, `frame-src` v CSP. Výsledek zapsat sem.
2. **Server – vlastnosti:** migrace (`note_property_defs`, `note_docs.props`), API definic, výtah hodnot, `/info`, testy práv a limitů.
3. **Web – panel vlastností:** sbalitelný panel, systémové řádky, přidání, úprava, mazání, pořadí, cs/en.
4. **Odkazy, zpětné odkazy a zmínky:** `note_refs`, uzly v editoru, zpětné odkazy ve vlastnostech, seznam zmínek.
5. **Historie:** snímky, retence, náhled, obnovení.
6. **Komentáře:** značka, vlákna, vyřešení, živé aktualizace.
7. **Šablony.**
8. **Úkol z textu.**
9. **Markdown:** export, import, YAML hlavička s vlastnostmi.
10. **Vložení webu** a admin přepínač.
11. **Dokumentace, OpenAPI, `security-audit`, zkouška ve dvou prohlížečích.**

## Otázky (rozhodnuto 2026-12-09, podle doporučení)
1. **Hodnoty vlastností v Yjs dokumentu** (doporučeno: sloučení, historie a export zdarma) nebo v tabulce (jednodušší dotazy, vlastní řešení konfliktů)?
2. **Definice na kolekci** (doporučeno) nebo globální pro uživatele? Kolekce je hranice sdílení, takže sdílená kolekce má společnou sadu.
3. **Smí komentovat čtenář?** Doporučuji ano, bez práva měnit text. Jinak by čtenář nemohl dát ani zpětnou vazbu.
4. **Uchování historie:** 24 h všechno, 30 dní denně, rok týdně. Přijatelné, nebo kratší?
5. **Vlastnosti na veřejné stránce:** doporučuji nezobrazovat.
6. **Pohled kolekce jako tabulka a filtry podle vlastností:** doporučuji jako samostatnou etapu 4, vlastnosti k tomu připravují sloupec `props`.

## Etapa 3 – výsledek (2026-12-09, větev `notes-spike`, necommitnuto)
Kroky 1 až 10 hotové, server 168 testů, web 73. Přehled toho, co se liší od plánu nebo je dobré vědět:
1. **Vlastnosti:** hodnoty žijí v Yjs mapě `props` poznámky, server je při každém uložení zkontroluje (`cleanProps`) do `note_docs.props`. Definice jsou na kolekci (`note_properties`, max 50). Panel je sbalitelný, systémové řádky (vytvořeno, změněno, autor, umístění, slova) plus vlastní. Sdílený uživatel vidí jen vlastnosti, které poznámka má, a ne umístění.
2. **Odkazy a zmínky:** `[[` vloží odkaz na poznámku, `@` zmínku člověka; `note_refs` se plní z dokumentu při uložení. Zpětné odkazy jsou ve vlastnostech, „Zmínky“ jsou v postranním panelu (`#/notes/mentions`). Zmíněný dostane upozornění, filtruje se podle práv ke čtení.
3. **Historie:** snímek při uložení nejdřív po 10 minutách se změněným textem, ruční (max 50) a před obnovením (`restore`). Uchování 24 h vše, 30 dní denně, rok týdně (`pruneVersions` v denním úklidu). Obnovení jde přímým spojením do živého dokumentu, takže ho okamžitě uvidí všichni.
4. **Komentáře:** kotva je dvojice relativních pozic Yjs uložená na serveru mimo dokument, takže může komentovat i čtenář. Jedna úroveň odpovědí, vyřešení, max 500 na poznámku.
5. **Šablony:** příznak na poznámce, „Nová z šablony“ zkopíruje obsah, hodnoty vlastností i soubory (nová id) a doplní `{{datum}}` a `{{název}}`.
6. **Úkol z textu (D-058):** příkaz `/úkol z řádku` vytvoří úkol ve vybraném seznamu a řádek se změní na odkaz `taskRef` (kolečko se stavem). Uživatel bez přístupu k seznamu vidí jen název řádku a hotovo/nehotovo přes `GET /notes/nodes/:id/tasks` (bez data a seznamu), odškrtnout nemůže. `note_refs` má druh `task`.
7. **Markdown:** export poznámky (`.md`, se soubory ZIP), složky a kolekce (ZIP, složky jako složky, `attachments/`, YAML hlavička s vlastnostmi, `[[odkazy]]`, `> [!info]`). Import `.md` nebo ZIPu včetně Obsidianu: složky, odkazy podle názvu, obrázky a přílohy, hlavička na vlastnosti (chybějící definice se založí). Limity: 2000 poznámek, 200 MB rozbaleno, 2 MB na poznámku, tečkové složky a `__MACOSX` se přeskočí. Knihovny: `marked` (převod do Yjs), `fflate` (čtení ZIPu).
8. **Vložení webu:** blok `embed`, jen `https://` s doménovým jménem (žádné IP, jednoslovné ani místní názvy), rámeček `sandbox="allow-scripts allow-popups allow-presentation"` bez same-origin, bez referreru, líně. CSP má `frame-src https:`. Admin přepínač v „Veřejné odkazy“ (výchozí zapnuto), vypnutý nebo veřejná stránka ukáže jen odkaz.
9. **Slash menu** a vlastní události editoru: `pick-file` a `make-task` musí bublat (`bubbles: true`), jinak je rodič neuslyší.
- Ověřeno v prohlížeči: vlastnosti, odkazy a zpětné odkazy, historie, komentáře, import, vložení stránky, dialog úkolu. Neověřeno v prohlížeči: výběr seznamu a odškrtnutí `taskRef` (testovací databáze neměla žádný seznam), šablony a seznam zmínek (jen testy serveru).
- Zbývá: `security-audit` nad novými plochami, zkouška ve dvou prohlížečích, NPM (`Websockets Support`, maskování `/p/*`).

## Etapa 3 – bezpečnostní kontrola (2026-12-09, cílená, bez artefaktů plného auditu)
Prověřeno: komentáře, historie, zpětné odkazy a zmínky, stav úkolů z řádků, vlastnosti, šablony, import a export Markdownu, vložení webu. Opraveno:
1. **Historie jen pro editory:** dřívější verze mohou obsahovat to, co bylo z poznámky odstraněno před sdílením. Seznam i náhled verzí vyžadují vlastníka nebo editora (čtenář 403, tlačítko skryté).
2. **Export Markdownu neukazuje sdílenému uživateli názvy poznámek a jména lidí** z hodnot vlastností typu poznámka a člověk, pokud není členem kolekce.
Přijato jako návrh, ne nález:
- `GET /notes/nodes/:id/tasks` prozradí hotovo/nehotovo jen u úkolů, které poznámka sama odkazuje; editor poznámky, který zná cizí UUID úkolu, se stav dozví (UUID není tajné, ale není ani uhodnutelné).
- Vložená stránka vidí IP čtenáře (bez referreru, bez cookies, sandbox); admin ji může vypnout. Doménové jméno směřující do místní sítě nejde filtrovat v prohlížeči.
- Import (D-122): ZIP smí nést `.remio-import.json` s `{"replace": {"cesta.md": "<id poznámky>"}}`, nahradit jde jen živou poznámku přímo v cílovém místě, předchozí znění se uloží do historie. Odpověď vrací `created` a `replaced` pro `POST /notes/collections/:id/import/undo`, strom hlásí `import_undo: true`. `POST /notes/markdown` převede text na bloky pro vložení do otevřené poznámky.
- Vlastnosti při importu: jména jsou jedinečná na vlastníka, takže vlastnost, kterou má vlastník v jiné kolekci, se do cílové jen připojí. Když importuje editor do cizí kolekce, dostane vlastnost nové jméno („Stav 2“), aby neviděl volby z kolekce, kterou nezná.
- Import ZIPu čte vše do paměti (limit 200 MB rozbaleno, rate limit exportu/importu).

## Web podle návrhu (2026-12-09)
Horní lišta poznámky má drobečky, stav „Uloženo / Ukládám…“ (podle nepotvrzených změn Hocuspocus) a přítomnost ostatních. Přepínač modulů je popover se dvěma řádky na modul. ⌘K je jedno okno nad úkoly i poznámkami (rozsah „Všude“ nebo „V této kolekci / V tomto seznamu“, Tab přepíná), hledá po začátcích slov bez diakritiky; pole v postranním panelu ho jen otevírá. Slash menu má podtitulky, skupiny „Bloky · „dotaz““ a „Další bloky“ a nápovědu kláves. U řádku seznamu úkolů je na hover „Převést na úkol“ (stejný tok jako slash „Úkol z řádku“).
Menu složky a poznámky: „Ikona a barva“ (složky a poznámky mají sloupec `color`, migrace 0014, ikona už byla), „Duplikovat“ (`POST /notes/nodes/:id/duplicate`, složka rekurzivně do 500 položek, soubory se kopírují) a „Přesunout do…“ (dialog se stromem; mezi kolekcemi jen vlastník obou). Zkratky ve stromu: N nová poznámka, F2 přejmenovat. Koš ukazuje počet položek.

## Správa vlastností (2026-12-09, D-063)
- Nastavení je velký dialog se sidebarem (Obecné, Úkoly, Poznámky); sekce Poznámky obsahuje správu vlastností (`web/src/components/settings/`): seznam s typem, rozsahem a počtem použití, editor s konceptem uloženým najednou (název, typ, rozsah, hodnoty s barvami, výchozí hodnota).
- Server: `GET/POST /notes/properties` (vlastní definice vlastníka), `PATCH/DELETE /notes/properties/:id`; `defsFor(collection)` vybere globální definice vlastníka kolekce a definice připojené ke kolekci a používají ho WebSocket, šablony, import a export.
- Přepis hodnot (přejmenování volby, odebrání volby, změna typu) jde přes `LiveAccess.edit`, takže otevřené editory ho vidí. Zrcadlo `note_docs.props` se po úpravě dokumentu přepočítá samo.
- Nová poznámka vytvořená na webu dostane výchozí hodnoty při prvním otevření (`notes.fresh`); šablona a duplikace je nepoužijí.
- Nezkoušeno ve dvou prohlížečích a se stovkami poznámek.

