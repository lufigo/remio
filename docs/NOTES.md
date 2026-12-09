# remio – poznámky

Rozhodnutí jsou v [decisions.md](decisions.md) (D-054 až D-060). Tady je plán 1. etapy.

## Stav (2026-12-09)
Hotové jsou kroky 2, 3, 4, 5 a 7 až na export: server (migrace `0003`, `noteAccess`, REST strom, koš a obnova, hledání, WebSocket s Yjs, úklid po 30 dnech, testy v `server/test/notes.test.ts`) a web (přepínač modulů, strom s přetahováním a kontextovým menu, Tiptap editor se slash menu, hledání ⌘K, koš, mobil). Ověřeno ručně v prohlížeči proti lokálnímu serveru. Zbývá krok 1 jako samostatná zkouška velikosti (editor je líný, +632 kB mimo hlavní balíček), krok 6 (soubory a obrázky), poznámky v exportu dat, Emoji přes `:` a pořadí bez přetahování. Zatím nenasazeno na `weby-de`, tam je napřed potřeba v NPM zapnout Websockets Support.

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

## Kroky
Každý krok končí zelenými testy.

1. **Ověření editoru a spojení (zkouška):** Tiptap ve Svelte 5, dvě okna píšou do jedné poznámky přes Hocuspocus, vše pod stávající CSP, `pnpm build` v Dockeru. Zjistit přírůstek velikosti webu.
2. **Server – strom:** migrace, `noteAccess`, CRUD, přesun (zákaz přesunu složky do sebe), koš a obnova, SSE. Testy včetně přístupu cizího uživatele.
3. **Server – obsah:** WebSocket, ukládání stavu a prostého textu, testy sloučení dvou klientů a restartu serveru.
4. **Web – kostra:** přepínač v hlavičce Remio, trasy `#/notes/…`, strom v panelu, kontextové menu, přetahování, koš s Vrátit, cs/en. Editor se načítá líně, úkoly se nezpomalí.
5. **Web – editor:** slash menu a všechny bloky, kurzory, stav uložení, mobilní zobrazení.
6. **Soubory:** nahrání, obrázky v textu, přílohy ke stažení.
7. **Hledání, export, úklid:** vyhledávání, poznámky v exportu dat, mazání po 30 dnech, dokumentace a `api/openapi.yaml`.

## Na co si dát pozor
- **Úklid souborů:** `sweepOrphans` maže soubory, které nezná z tabulky `attachments`. Soubory poznámek zůstanou v `/data/attachments` (kvůli zálohám), takže musí číst i `note_files`, jinak je po dni smaže. Povinný test.
- **WebSocket:** cookie se posílá při navázání a CSRF hlavičku poslat nejde, proto povinná kontrola `Origin`. Spojení se musí zavřít při odhlášení, blokaci a vypršení tokenu.
- **CSP:** `style-src 'self'` blokuje vložené styly. Tiptap `injectCSS: false`, vlastní vykreslení kurzorů. CSP se neuvolňuje.
- **Obrázky:** dnešní přílohy se vždy stahují. Inline jen PNG, JPEG, GIF a WebP ověřené podle obsahu, nikdy SVG.
- **Nasazení:** v Nginx Proxy Manageru zapnout Websockets Support.
