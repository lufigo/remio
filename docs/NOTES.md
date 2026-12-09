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
5. Heslo odkazu: po 10 špatných pokusech se odkaz na 15 minut zamkne (429) bez ohledu na adresu; počítadlo je v paměti. Po nasazení ověřit `TRUST_PROXY=true`.
- Testy: server 138, web 67.
