# Rozhodnutí

Lehké ADR, append-only. Nic se nemaže – staré rozhodnutí se označí „Nahrazeno D-xxx“. Číslování je sekvenční a nemění se.

Všechna rozhodnutí níže padla 2026-11-28 v rozhovoru s uživatelem a jsou ve stavu Platné.

## D-001 – Offline-first klienty
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Připomínky musí fungovat bez sítě.
- **Rozhodnutí:** Každý nativní klient má lokální DB a synchronizuje na pozadí.
- **Alternativy:** Online-only s cache (zamítnuto, nefunguje bez sítě).
- **Důsledky:** Sync s tombstony, verzemi a konflikty je jádro systému.

## D-002 – Nativní klienty
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Pocit jako Apple Reminders, notifikace, widgety.
- **Rozhodnutí:** SwiftUI pro iPad/iPhone/Mac (společný kód), Kotlin/Compose pro Android, Windows později zvlášť.
- **Alternativy:** Flutter/Tauri/React Native, PWA.
- **Důsledky:** Dvě až tři kódové základny, generované API klienty (D-020).

## D-003 – Backend TypeScript + Postgres
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Server a webová administrace.
- **Rozhodnutí:** TypeScript (Hono nebo Fastify) s Postgresem.
- **Alternativy:** Go, jiné frameworky.
- **Důsledky:** Hono vs Fastify dořešit při startu serveru.

## D-004 – Sdílení seznamů od v1
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Screenshot ukazuje sdílené seznamy.
- **Rozhodnutí:** Seznam má vlastníka a členy; všichni členové upravují; úkol lze přiřadit členovi. Bez jemnějších rolí.
- **Alternativy:** Jen soukromá data; role vlastník/editor/čtenář.
- **Důsledky:** Oprávnění podle členství, větší rozsah v1.

## D-005 – Konflikty: last-write-wins po polích
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Stejný úkol se může offline změnit na dvou zařízeních.
- **Rozhodnutí:** Každé pole má vlastní časovou značku, vyhraje pozdější.
- **Alternativy:** CRDT.
- **Důsledky:** Poznámky se při souběžné editaci neslučují, vyhraje poslední.

## D-006 – Připomínky: lokální plánování + server push
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Spolehlivost připomínek.
- **Rozhodnutí:** Primárně lokální notifikace z lokální DB, server push (APNs/FCM) jako záloha a probuzení syncu.
- **Alternativy:** Jen lokální, jen server push.
- **Důsledky:** iOS limit 64 notifikací, klient plánuje okno nejbližších.

## D-007 – Self-hosted pro malý okruh
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Určení a provoz.
- **Rozhodnutí:** Jedna instance v Dockeru pro autora a jeho okruh, uživatelé z PocketID. Registrace a lokální účty později.
- **Důsledky:** Bez limitů, plateb a škálování.

## D-008 – Přílohy na disku serveru
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Úložiště příloh.
- **Rozhodnutí:** Soubory na disku/volume, metadata v Postgresu, limit ~25 MB, čtení přes autorizované API.
- **Alternativy:** S3/MinIO.
- **Důsledky:** Zálohy musí zahrnout přílohy.

## D-009 – Floating time a celodenní připomínky
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Připomínka je primární, termín volitelný.
- **Rozhodnutí:** Čas je místní bez pásma. Celodenní připomínka zazní ve výchozí hodinu 9:00 (nastavitelné) a po termínu jde jako prošlá. Ruční pořadí úkolů v seznamu.
- **Alternativy:** Absolutní UTC + ruční pásmo; automatické řazení.
- **Důsledky:** Ruční pásmo se nedělá; pozice úkolů se synchronizují.

## D-010 – Opakování se volí u každého úkolu
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Sémantika dalšího výskytu.
- **Rozhodnutí:** U úkolu přepínač „podle rozvrhu / od splnění“. Opakování neklonuje úkol, posune termín a zapíše splnění do historie (D-024).
- **Alternativy:** Jen pevný rozvrh.
- **Důsledky:** Více logiky a UI, nutné testy.

## D-011 – Naléhavé je hlasitý alarm
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Odpovídá budíku v Apple Reminders.
- **Rozhodnutí:** iOS time-sensitive/critical, Android high-priority kanál s opakováním do potvrzení.
- **Alternativy:** Jen vizuální značka.
- **Důsledky:** iOS vyžaduje zvláštní oprávnění.

## D-012 – Pole úkolu a smart seznamy ve v1
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Rozsah modelu.
- **Rozhodnutí:** Podúkoly (jedna úroveň), předběžná připomínka, vlajka, priorita, poznámky s URL, přílohy. Smart seznamy Dnes, Naplánované, Vše, Naléhavé, Vyřízené.
- **Alternativy:** Užší rozsah.
- **Důsledky:** Model v DESIGN.md.

## D-013 – Značky patří seznamu a mají barvy
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Značky versus sdílení.
- **Rozhodnutí:** Spravované značky s barvou patří seznamu; boční panel slučuje značky stejného názvu napříč seznamy.
- **Alternativy:** Značky uživatele; volné hashtagy.
- **Důsledky:** Při přesunu úkolu mezi seznamy se značky mapují podle názvu.

## D-014 – Sync: pull/push podle kurzoru + SSE a push
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Automatický i ruční sync.
- **Rozhodnutí:** REST push/pull s kurzorem, SSE a tichý push pro okamžité změny, ruční vynucení (pull-to-refresh, tlačítko).
- **Alternativy:** WebSocket.
- **Důsledky:** Jednotný protokol pro všechny klienty.

## D-015 – Soft delete a úklid po 30 dnech
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Mazání a obnova.
- **Rozhodnutí:** Tombstone s obnovením, po 30 dnech fyzické smazání včetně příloh.
- **Alternativy:** Tombstone bez koše.
- **Důsledky:** Úklidová úloha na serveru.

## D-016 – Administrace a webový klient
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Rozsah webu.
- **Rozhodnutí:** Web je plný klient online s cache plus administrace: uživatelé, stav systému a zálohy, správa zařízení.
- **Alternativy:** Plně offline PWA.
- **Důsledky:** Jedna implementace syncu méně.

## D-017 – Auth: OIDC PKCE přes PocketID, vlastní tokeny
- **Datum:** 2026-11-28
- **Stav:** Platné, PocketID je jen jedna z možností, doplněno D-075
- **Kontext:** Přihlášení nativních klientů a budoucí lokální účty.
- **Rozhodnutí:** Systémový prohlížeč, PKCE, server vydá vlastní access a refresh token po zařízení. První přihlášený je admin.
- **Alternativy:** Přímé tokeny PocketID.
- **Důsledky:** Lokální účty a registrace se přidají bez změny klientů.

## D-018 – Rozšíření ve v1
- **Datum:** 2026-11-28
- **Stav:** Částečně nahrazeno D-038
- **Kontext:** Pohodlí zadávání.
- **Rozhodnutí:** Rychlé zadání přirozeným jazykem (česky), widgety, share extension. Import z Apple Reminders zatím ne.
- **Alternativy:** Užší v1.
- **Důsledky:** Velký rozsah, plánovat po etapách.

## D-019 – Pořadí klientů
- **Datum:** 2026-11-28
- **Stav:** Platné (D-036 zrušeno, viz D-040)
- **Kontext:** Plán dodávky.
- **Rozhodnutí:** Server a web, potom Android, Mac a iPad (podle zadání uživatele), Windows později.
- **Alternativy:** Apple dříve (iPad je primární zařízení).
- **Důsledky:** iPad až poslední, přesto primární; při plánování to připomenout.

## D-020 – OpenAPI jako kontrakt, monorepo
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Typová shoda mezi třemi platformami.
- **Rozhodnutí:** OpenAPI ze Zod schémat, generované Swift a Kotlin klienty, jedno monorepo.
- **Alternativy:** Ručně psané klienty.
- **Důsledky:** Generátor v build procesu.

## D-021 – Push přes APNs a FCM
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Záloha připomínek a probuzení syncu.
- **Rozhodnutí:** Uživatel má nebo pořídí Apple Developer účet a Firebase projekt; klíče v konfiguraci instance.
- **Alternativy:** Jen lokální notifikace.
- **Důsledky:** Klíče nikdy do repa.

## D-022 – Pouze TLS
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Spojení klient–server musí být šifrované.
- **Rozhodnutí:** Jen HTTPS (TLS 1.2+, lépe 1.3) za reverse proxy, HSTS, iOS ATS a Android bez cleartextu. Bez pinningu, bez šifrování dat v klidu a bez E2E.
- **Alternativy:** Pinning, šifrování disku/DB, E2E.
- **Důsledky:** E2E by zlomilo web, sdílení a serverové hledání.

## D-023 – Notifikace přiřazených úkolů
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Sdílené seznamy.
- **Rozhodnutí:** Připomínku dostane jen řešitel, bez přiřazení tvůrce. Změna přiřazení pošle jednorázovou notifikaci novému řešiteli; notifikace přiřazených jdou vypnout v nastavení.
- **Alternativy:** Všichni členové.
- **Důsledky:** Pravidlo je i v plánování lokálních notifikací.

## D-024 – Vyřízené úkoly
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** 418 vyřízených úkolů a opakování.
- **Rozhodnutí:** Archiv bez limitu s vyhledáváním; klienti synchronizují posledních 90 dní, starší na vyžádání. Opakování zapisuje historii splnění.
- **Alternativy:** Automatické mazání po X dnech.
- **Důsledky:** Pull API musí umět filtr podle stáří.

## D-025 – Zálohy
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Obnova dat.
- **Rozhodnutí:** Dokumentovaný `pg_dump` + přílohy na hostiteli; export z administrace (celý pro admina, vlastní data pro uživatele).
- **Alternativy:** Plánované zálohy v aplikaci.
- **Důsledky:** Návod v dokumentaci provozu.

## D-026 – Název a lokalizace
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Pracovní název a jazyky.
- **Rozhodnutí:** Název remio (pracovní), UI česky a anglicky s i18n od začátku.
- **Alternativy:** Jen čeština.
- **Důsledky:** České skloňování a plurály v překladech.

## D-027 – Android: dynamické barvy (Material You)
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Uživatel chce, aby si Android klient bral barvy ze systému.
- **Rozhodnutí:** Na Androidu 12+ paleta z tapety (`dynamicLightColorScheme` / `dynamicDarkColorScheme`), výchozí modrá na starších zařízeních nebo při vypnutí. Všechny barvy jsou tokeny, barvy významu (Naplánované, Naléhavé, barvy seznamů) zůstávají pevné.
- **Alternativy:** Pevná značková paleta.
- **Důsledky:** Přepínač „Dynamické barvy“ v Nastavení (výchozí **vypnuto** od 2026-11-30, aby vzhled odpovídal návrhu; zapnout jde v Nastavení); návrh v artefaktu Android (artboard Dynamické barvy).

## D-028 – Časová značka změn: HLC
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Konflikty po polích (D-005) potřebují řazení odolné proti nepřesným hodinám zařízení.
- **Rozhodnutí:** Hybridní logické hodiny (HLC) u každého pole a tombstonu. Server odmítne značky víc než 5 minut v budoucnosti.
- **Alternativy:** Čas serveru při přijetí (offline změna by prohrála jen kvůli pozdějšímu syncu), čas klienta.
- **Důsledky:** Implementace HLC na všech třech platformách, testy řazení.

## D-029 – ID záznamů: UUIDv7 z klienta
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Záznamy vznikají offline.
- **Rozhodnutí:** Klient generuje UUIDv7, push je idempotentní (`change_id`).
- **Alternativy:** Číselná ID ze serveru s mapováním.
- **Důsledky:** Žádné mapování ID, bezpečné opakování odeslání.

## D-030 – Kurzor syncu: globální čítač změn
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Stahování změn u sdílených seznamů.
- **Rozhodnutí:** Server drží rostoucí `seq`, klient si pamatuje poslední. Pull vrací jen záznamy z dostupných seznamů. Při přidání do seznamu se navýší `seq` jeho záznamům.
- **Alternativy:** Kurzor zvlášť pro každý seznam.
- **Důsledky:** Kurzor starší než 30 dní vyžaduje plný resync (`410 cursor_expired`). Specifikace v `docs/SYNC.md`.

## D-031 – Datový model Postgres
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Návrh tabulek pro server a sync.
- **Rozhodnutí:** Schváleno podle `docs/DATA-MODEL.md`: společná sync pole (`id`, `seq`, `hlc jsonb`, tombstone), čas připomínky jako `remind_date` + `remind_time` bez pásma, opakování jako vlastní JSON (`repeat_rule`), značky úkolu jako záznamy `task_tag`, oprávnění přes `list_members`, e-mail se neukládá.
- **Alternativy:** RRULE místo vlastního JSON, `hlc` ve zvláštních sloupcích.
- **Důsledky:** Otevřené zůstávají osobní pořadí seznamů a nástroj pro migrace (rozhodnout při startu serveru).

## D-032 – HTTP framework: Fastify
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** D-003 nechal výběr mezi Hono a Fastify.
- **Rozhodnutí:** Fastify se Zod schématy (OpenAPI přes fastify-zod-openapi).
- **Alternativy:** Hono.
- **Důsledky:** Specifikace serveru v `docs/SERVER.md`, kontrakt v `api/openapi.yaml`.

## D-033 – DB vrstva: Drizzle ORM
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Přístup k Postgresu a migrace.
- **Rozhodnutí:** Drizzle ORM a drizzle-kit migrace (typované schéma, SQL migrace, surový SQL pro sync dotazy).
- **Alternativy:** Kysely, surový SQL.
- **Důsledky:** Schéma v `server/src/db/schema.ts` podle DATA-MODEL.md.

## D-034 – Runtime: Node.js LTS + pnpm
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Provoz self-hosted v Dockeru a monorepo.
- **Rozhodnutí:** Node.js LTS a pnpm workspaces.
- **Alternativy:** Bun.
- **Důsledky:** Build do `dist`, vývoj přes `tsx`.

## D-035 – Jediné datum úkolu, bez termínu
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Model měl datum připomínky i volitelný termín, ale návrh UI termín nikde nenabízí a uživatel by je nerozlišil.
- **Rozhodnutí:** Úkol má jen datum a čas připomínky (`remind_date` + `remind_time`). `due_date` se z v1 vyřazuje. „Po termínu“ znamená prošlá připomínka.
- **Alternativy:** Ponechat termín jako druhé datum.
- **Důsledky:** Odstraněno z DATA-MODEL.md a PROJECT.md. Případný termín později jako nové pole.

## D-036 – Pořadí klientů (nahrazuje D-019)
- **Datum:** 2026-11-28
- **Stav:** Zrušeno D-040 (vzniklo nedorozuměním, „iPad primární“ se týká vzhledu, ne pořadí dodávky)
- **Kontext:** iPad je primární zařízení, ale byl poslední. Sync a připomínky je potřeba ověřit na něm včas a produkt používat denně.
- **Rozhodnutí:** Server a web, hned potom tenký iPad klient (seznamy, úkoly, sync, lokální připomínky), pak Android, potom Mac.
- **Alternativy:** Pořadí z D-019.
- **Důsledky:** Sync a připomínky se testují na primárním zařízení dříve. Před iPadem je nutné rozhodnout lokální DB klienta.

## D-037 – Plný resync nevzkřísí smazané záznamy
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Po `410 cursor_expired` by klient nahráním všech neznámých lokálních záznamů vrátil záznamy, které jiné zařízení smazalo a server už odstranil.
- **Rozhodnutí:** Klient po plném resyncu nahraje jen záznamy s nepotvrzenou změnou ve frontě. Ostatní, které server nezná, lokálně smaže.
- **Alternativy:** Nahrát vše.
- **Důsledky:** Klient musí odlišit frontu nepotvrzených změn od synchronizovaných dat. Test v simulátoru syncu.

## D-038 – Odložení částí rozsahu do v1.1
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Rozsah v1 je velký pro jednoho vývojáře a přirozený jazyk vyžaduje tři implementace parseru.
- **Rozhodnutí:** Do v1.1 se odkládá rychlé zadání přirozeným jazykem, widgety, share extension a přílohy. V1 je jádro: seznamy, úkoly, připomínky, sync, sdílení.
- **Alternativy:** Vše ve v1 (D-018).
- **Důsledky:** Etapa 4 v SERVER.md se zúží na sdílení, přílohy se přesunou za ni. Datový model příloh zůstává.
- **Aktualizace 2026-11-29:** Web už má přílohy (D-008) i chytré zadání (D-043), zbývají widgety a share extension.

## D-039 – Critical Alerts požádat včas
- **Datum:** 2026-11-28
- **Stav:** Nahrazeno D-070
- **Kontext:** Alarm přerušující tichý režim na iOS vyžaduje entitlement Critical Alerts, který Apple schvaluje ručně a bez záruky.
- **Rozhodnutí:** Požádat o entitlement před začátkem iPad klienta. Bez schválení použít time-sensitive a v UI to říct.
- **Alternativy:** Spoléhat jen na time-sensitive.
- **Důsledky:** D-011 platí s tímto omezením. Opakování alarmu na iOS jde jen předplánovanými notifikacemi.

## D-040 – iPad je primární pro vzhled a rozložení, pořadí klientů zůstává
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** „iPad primární“ znamenalo, že rozložení a vzhled se navrhují hlavně pro tablet, ne pro iPhone. Neznamenalo to přednost v pořadí dodávky.
- **Rozhodnutí:** Apple UI se navrhuje tablet-first (víceúrovňový layout se sidebarem a detailem, jako web), iPhone je odvozená kompaktní varianta. Pořadí klientů zůstává podle D-019: web, Android, Mac, iPad.
- **Alternativy:** iPad jako první dodaný klient (D-036).
- **Důsledky:** Design iPad layoutu patří mezi vstupy před implementací Apple klienta. Web a Mac sdílejí rozložení. Ověření syncu a připomínek na iPadu přijde později, riziko řešit prototypem připomínek (iOS) dřív.

## D-041 – Web: Svelte 5 + Vite + TypeScript
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Web je plný klient online s cache a administrace (D-016), framework byl otevřená otázka.
- **Rozhodnutí:** Svelte 5 (runes) a Vite, TypeScript, statický build servírovaný serverem z `WEB_DIR`. Hash routing, bez SSR. Klient mluví stejným sync API jako ostatní (pull, push s HLC po polích, SSE), ale bez trvalé fronty změn (D-016). Stávající administrace v prostém JS zůstává jako statická stránka, dokud se nepřepíše.
- **Alternativy:** React + Vite.
- **Důsledky:** Web potřebuje vlastní HLC, UUIDv7 a fractional index (knihovna `fractional-indexing`, zatím jen na webu, volba pro Swift a Kotlin zůstává otevřená). Dynamické styly jen přes CSSOM, kvůli CSP bez inline stylů.

## D-042 – Smazání jde přes koš, konečné je až po 30 dnech
- **Datum:** 2026-11-28
- **Stav:** Platné
- **Kontext:** Etapa 3 syncu brala smazání jako konečné (tombstone s nejvyšší HLC vyhrává, „zpět“ znamenalo nový záznam). Design přitom počítá s košem a obnovou a uživatel ji chce.
- **Rozhodnutí:** Smazání a obnova jsou dva nezávislé registry „vyhrává novější“: `deleted` a `restored` (HLC). Záznam je v koši, dokud je `deleted` novější než `restored`. Obnova vrací stejný záznam, takže se vrátí i přílohy, značky, členové a podúkoly. Úpravy polí se slučují i v koši. Konečné je smazání až úklidem po 30 dnech (D-015), pak obnova selže s `not_found`. Obnova nesmí nechat záznam viset: podúkol vyžaduje živého rodiče, `task_tag` živý úkol i značku, a značku nejde obnovit, když je její název zabraný (`conflict`).
- **Alternativy:** Obnova jako kopie s novým `id` a odkazem `restored_from` (zavrženo: ztrácí přílohy a členy, vyžaduje další sloupce).
- **Důsledky:** Každý synchronizovaný řádek má `restored_hlc`, push i pull nesou `restored`. Klienti počítají „v koši“ jako `deleted > restored`. D-037 platí beze změny: po `cursor_expired` se nahrávají jen záznamy s nepotvrzenou změnou. Úklid maže jen řádky s `deleted_at`, obnovený záznam má `deleted_at` prázdné.

## D-043 – Chytré zadání na webu, parser je vzor pro nativní klienty
- **Datum:** 2026-11-29
- **Stav:** Platné
- **Kontext:** D-038 odložilo přirozený jazyk do v1.1, web ale mohl parser snadno přidat a návrh ho ukazuje.
- **Rozhodnutí:** Web rozpoznává z napsaného řádku datum (dnes, zítra, pozítří, dny v týdnu, `d.m.`, ISO, „za N dní“), čas (`v 12`, `12:30`, `5pm`), opakování (každý den až rok, „každé 2 týdny“, denně a spol.), `#značky` a priority `!` až `!!!`, česky i anglicky. Cokoli nerozpoznané zůstane v názvu. Den v týdnu znamená nejbližší po dnešku, `d.m.` v minulosti znamená příští rok.
- **Alternativy:** Čekat na v1.1 se třemi implementacemi najednou.
- **Důsledky:** `web/src/lib/smart.ts` a `web/test/smart.test.ts` jsou referenční implementace a sdílené testovací vektory pro Swift a Kotlin. Vyřízené starší než 90 dní jdou přes `GET /archive` (D-024), na webu jen ke čtení.

## D-044 – Release image na ghcr.io, jen na tag a po souhlasu
- **Datum:** 2026-11-29
- **Stav:** Platné
- **Kontext:** Repo je veřejné a patří organizaci, GitHub Actions a ghcr jsou pro veřejná repa zdarma. Dřívější rozhodnutí „žádné CI na GitHubu“ (commit `bfb493a`) platilo pro soukromé repo.
- **Rozhodnutí:** Workflow `.github/workflows/image.yml` běží jen při pushi tagu `v*`. Nejdřív pustí typecheck a testy (včetně Postgres), potom postaví image `linux/amd64` a `linux/arm64` a pushne ho do `ghcr.io/lufigo/remio` (tagy verze, `major.minor`, `latest`). `arm64` se staví nativně na hostovaném ARM runneru (zdarma pro veřejná repa) a obě architektury se spojí do jednoho tagu. Schválení je jedno, na jobu `gate`. Tag a tím nový build vznikne jen po výslovném souhlasu majitele, vždy se ptát.
- **Alternativy:** Build při každém pushi na `main` (zavrženo, zbytečné buildy a riziko neúmyslného vydání), arm64 na hostovaném runneru.
- **Důsledky:** Server nasazuje `docker compose pull && up -d` místo buildu ze zdrojáků. Nic placeného: žádné větší runnery, jen standardní `ubuntu-24.04`. `docker-compose.yml` má `image:` s `REMIO_TAG`, lokálně dál `up --build`.

## D-045 – Zabezpečení repa a vydání
- **Datum:** 2026-11-29
- **Stav:** Platné
- **Kontext:** Repo je veřejné a patří organizaci, GitHub Actions spouštějí kód a mají přístup k zápisu do registru.
- **Rozhodnutí:** Actions jen pro vybrané akce (od GitHubu a `docker/*`) s povinným připínáním na celý commit SHA, výchozí token `read`, Actions nesmí schvalovat pull requesty, workflow od všech externích přispěvatelů se schvalují. Vydání jede jen z tagů `v*` přes environment `release` se schválením majitele. Ruleset `Release tags` omezuje vytvoření, změnu a smazání tagů `v*` a force push, ruleset `main` zakazuje smazání a force push. Zapnuté jsou secret scanning, push protection, Dependabot (alerts, security updates, týdně akce a Docker) a private vulnerability reporting. V organizaci 2FA a rozpočet 0 $ pro Actions a Packages.
- **Alternativy:** Povinné pull requesty na `main` (zbytečné pro jednoho vývojáře), build bez schvalování (zavrženo, D-044).
- **Důsledky:** Nové akce se přidávají připnuté na SHA a Dependabot je aktualizuje. Major verze Node v Dockerfile se mění ručně (`node:26` nemá corepack). Vytvoření tagu vyžaduje bypass správce. `pnpm-workspace.yaml` má override `esbuild@<0.25.0` kvůli upozornění na zranitelnost přes `drizzle-kit`.

## D-046 – Ikony jen z Tabler Icons
- **Datum:** 2026-11-29
- **Stav:** Platné, pro Apple upraveno D-067
- **Kontext:** Web používal emoji a vlastní SVG, vzhled byl nejednotný.
- **Rozhodnutí:** Ikony webu jsou výhradně z Tabler Icons (outline), emoji se nepoužívají. Malá sada pro rozhraní se přibaluje přes Vite plugin (`virtual:tabler-ui`, mapování v `web/src/lib/ui-icons.json`), celá sada (5 509 ikon) se načítá líně jen pro výběr ikony seznamu a pro seznamy s ikonou. Výběr ikony je filtrovatelný seznam všech ikon, v bílé barvě na barvě seznamu.
- **Alternativy:** Emoji (původní stav), SF Symbols jen pro Apple.
- **Důsledky:** Pole `icon` seznamu drží název ikony Tabler (např. `briefcase`), starší emoji zobrazí výchozí ikonu. Nativní klienty musí názvy namapovat na vlastní sadu nebo přibalit Tabler. Design artefakt je potřeba dorovnat.


## D-047 – Android klient: rozsah, stack a umístění
- **Datum:** 2026-11-29
- **Stav:** Platné
- **Kontext:** Po webu a serveru je na řadě Android (D-019).
- **Rozhodnutí:** Složka `remio-android/` v tomto repu, `applicationId` `cz.remio.android`, minSdk 31 (dynamické barvy z D-027 jsou vždy k dispozici, fallback jen při vypnutí). Kotlin, Compose (Material 3), Room jako lokální DB a fronta změn, Retrofit + OkHttp + kotlinx.serialization (SSE přes OkHttp), Hilt, WorkManager pro sync, FCM pro tichý push. Moduly začínají jako `app` + `core`. Layout je adaptivní (window size classes): telefon jedna kolona, tablet a skládací zařízení sidebar + seznam + detail. HLC, UUIDv7, fractional index a parser chytrého zadání jsou vlastní porty z webu a serveru ověřené sdílenými JSON vektory. Rozsah po etapách: 1) přihlášení, sync, seznamy a úkoly, 2) připomínky a alarm, 3) sdílení a členové, 4) přílohy, chytré zadání, koš a archiv. Widgety a share extension až v1.1 (D-038).
- **Alternativy:** Ktor + Koin nebo SQLDelight (pro případné KMP), plná parita s webem hned, jen telefon.
- **Důsledky:** Otevřená otázka „lokální DB klientů“ je pro Android vyřešena (Room). Test vektory musí být sdílené se serverem. Mapování názvů ikon Tabler (D-046) na Androidu je potřeba vyřešit (přibalit sadu).

## D-048 – Android: přihlášení a připomínky
- **Datum:** 2026-11-29
- **Stav:** Platné
- **Kontext:** Nativní přihlášení přes PocketID a spolehlivý alarm (D-006, D-011).
- **Rozhodnutí:** Přihlášení přes AppAuth a Chrome Custom Tab, návrat přes custom scheme (v PocketID povolit jeden redirect), klient posílá server `POST /auth/login` s `code`, `code_verifier` a `redirect_uri`. Připomínky plánuje klient z lokální DB přes `AlarmManager.setExactAndAllowWhileIdle`, oprávnění `SCHEDULE_EXACT_ALARM` s onboardingem, kanály s vlastním zvukem, naléhavé jako full-screen intent s opakováním do potvrzení, přeplánování po restartu a po každém pullu. FCM je jen záloha a probuzení syncu.
- **Alternativy:** App Link na doméně (víc provozní práce), WorkManager místo přesných alarmů (nepřesné kvůli Doze).
- **Důsledky:** Tokeny v Keystore. Redirect URI je potřeba doplnit do PocketID a do OpenAPI popisu.

## D-049 – Android: distribuce přes Google Play
- **Datum:** 2026-11-29
- **Stav:** Platné
- **Kontext:** Uživatel chce interní a uzavřené testování v Google Play.
- **Rozhodnutí:** Distribuce přes Google Play (interní, potom uzavřené testování). Účet Play Console a Firebase projekt jsou vstupem před první distribucí.
- **Alternativy:** Podepsané APK z GitHub Release.
- **Důsledky:** Riziko: Play omezuje `USE_EXACT_ALARM` a `USE_FULL_SCREEN_INTENT` (od Androidu 14 jen pro budíky a telefonování), proto použijeme `SCHEDULE_EXACT_ALARM` s ručním povolením a připravíme zdůvodnění. Podpisový klíč a keystore nikdy v repu (AGENTS.md).
- **Aktualizace 2026-11-29:** Kromě Google Play se vydává i podepsané APK jako příloha GitHub Release (stejný tag `v*` a schválení v environmentu `release`, D-044, D-045). Keystore jen jako secret environmentu `release`, nikdy v repu. Podpis APK a Play se musí shodovat, jinak nejde přeinstalovat jedno přes druhé: buď se Play App Signing nastaví na vlastní klíč, nebo APK dostane `applicationIdSuffix` (a jde instalovat vedle). Rozhodnuto: vlastní klíč pro Play App Signing, jeden klíč pro oba kanály.

- **Aktualizace 2026-11-29 (D-047):** Android klient se staví podle skillu [claude-android-ninja](https://github.com/Drjacky/claude-android-ninja) (Apache-2.0, ověřeno na commitu `5d40f86`): version catalog, convention pluginy v `build-logic/`, Room 3 se `SQLiteDriver`, Navigation3, adaptivní layout, Detekt a Spotless. Při rozporu platí rozhodnutí remio (D-047 až D-049, `docs/SYNC.md`), skill dává vzory a pinované verze. Nejdřív se čte `settings.gradle.kts` a katalog, až potom se kopírují šablony z `assets/`.

## D-050 – Android: úkoly v kalendáři zařízení, úpravy jdou zpět
- **Datum:** 2026-11-29
- **Stav:** Platné
- **Kontext:** Uživatel chce vidět úkoly v Google Kalendáři a kalendářích výrobců a upravovat je přímo tam.
- **Rozhodnutí:** Android zrcadlí úkoly s datem do Calendar Provideru, jeden kalendář na seznam (barva a viditelnost zvlášť). Úpravy v kalendáři (název, poznámky, datum a čas, celodenní, opakování, smazání) jdou zpět do úkolu, nová událost v kalendáři seznamu je nový úkol v něm. Dokončený úkol zůstane v kalendáři s předponou „Hotovo“ (kalendář nezná „splněno“). Opakování, které remio neumí (např. „druhé úterý“), se vrátí do původní podoby a ukáže se hláška. Při souběžné změně vyhrává úkol. Připomínky zůstávají na remiu, události mají vypnuté alarmy kalendáře.
- **Alternativy:** Jeden společný kalendář remio, jen čtení, Google Tasks API (data by šla přes cloud Googlu, proti self-hostu).
- **Důsledky:** Oprávnění `READ_CALENDAR` a `WRITE_CALENDAR`. Úpravy se do remia dostanou při dalším běhu aplikace (pozorovatel funguje jen za běhu procesu). Kalendář typu „na zařízení“ nemusí ukazovat každá verze Google Kalendáře, ověřit na zařízení, záloha je vlastní typ účtu se sync adaptérem. Smazání události v kalendáři smaže úkol do koše (D-042), proto je pojistka proti hromadnému zmizení událostí.

## D-051 – Jedno vydání pro všechny platformy
- **Datum:** 2026-11-30
- **Stav:** Platné, pro Apple upraveno D-068
- **Kontext:** Majitel chce vydávat server a klienty (Android, Mac, iPhone, Windows) naráz do jednoho vydání.
- **Rozhodnutí:** Jediný workflow `release.yml` (nahrazuje `image.yml` a `android.yml`) se spouští třemi tagy: `vX.Y.Z` vydá všechno, `server-vX.Y.Z` jen server, `android-vX.Y.Z` jen Android (druhá část se nemění, verze se pak mohou lišit). Image serveru se označí verzí bez předpony `server-`. Další platformy dostanou vlastní předponu (`apple-v…`, `windows-v…`). Po testech serveru a Androidu následuje jedno schválení v environmentu `release`, pak paralelně image serveru (ghcr.io, amd64 a arm64) a podepsaný Android, nakonec job `publish` vytvoří jeden GitHub Release se soubory všech platforem. Podpisové secrets jsou v environmentu `release` (schvalovatel majitel, jen tagy `v*`). Job `android` na něj odkazuje a čeká paralelně s `gate` (obojí `needs` jen testy), takže GitHub je schvaluje jedním kliknutím a klíče nikdy nejsou dostupné bez schválení. Apple joby (Mac, iPad, iPhone) a případně Windows se přidají jako další joby, které nahrají soubor jako artefakt.
- **Alternativy:** Samostatné tagy a verze pro každou platformu (víc práce, nesladěné verze), podpisové secrets jako repo secrets (čitelné z každého workflow), druhé environment bez schvalovatele (secrets by chránil jen seznam tagů).
- **Důsledky:** iPhone a iPad nejdou instalovat ze souboru, Apple job nahraje build do TestFlight a do Release jen odkaz. Mac potřebuje účet Apple Developer, Developer ID a notarizaci. Windows klient v plánu není, nutné samostatné rozhodnutí. Selhání jedné platformy se řeší znovuspuštěním jen neúspěšných jobů. Nepřipnutá čísla verzí klientů se zvyšují společně i bez změny.

## D-052 – Klienty pro Windows a Linux
- **Datum:** 2026-12-01
- **Stav:** Platné (záměr), technologie otevřená
- **Kontext:** Majitel chce, aby remio bylo opravdu multiplatformní: kromě webu, Androidu a Apple i desktopová aplikace pro Windows a Linux.
- **Rozhodnutí:** Vznikne klient pro Windows a klient pro Linux, offline-first stejně jako ostatní (lokální DB, sync podle D-014, připomínky přes systémová oznámení). Pořadí upřesní majitel, po Androidu a Apple klientech. Technologie se **nerozhodla**: kandidáti jsou Tauri (sdílený webový kód), Compose Multiplatform Desktop (sdílený Kotlin z Androidu) a nativní .NET. Rozhodne se před zahájením, spolu s lokální DB a knihovnami HLC, UUIDv7 a fractional index pro danou platformu.
- **Alternativy:** Jen web a nainstalovaná webová aplikace (PWA) na desktopu, což už funguje, ale bez spolehlivých připomínek při zavřeném prohlížeči.
- **Důsledky:** Do vydání (D-051) přibudou tagy `windows-v*` a `linux-v*` a joby na Windows a Linux runnerech, podepisování pro Windows je samostatné téma. Připomínky při vypnuté aplikaci a systémový push jsou na desktopu hlavní riziko (D-006), ověřit jako první.

## D-053 – Android: rozložení na skládacím telefonu
- **Datum:** 2026-12-07
- **Stav:** Platné, v aplikaci provedeno 2026-12-07 (ověřeno na emulátoru, ne na skutečném Foldu)
- **Kontext:** Na vnitřním displeji Z Fold (asi 930 × 650 dp) dostává aplikace tři panely a na detail zbývá asi 150 dp, tlačítko „Nový úkol“ je tam dvakrát.
- **Rozhodnutí:** Vnější displej se chová jako běžný telefon. Vnitřní na šířku: boční lišta, seznam úkolů a detail; seznamy se vysouvají z lišty přes obsah. Vnitřní na výšku: lišta a jeden panel, detail jako panel zprava. Jediné „Nový úkol“ je nahoře v liště, hledání jen v liště.
- **Alternativy:** Seznamy a úkoly vedle sebe, tři úzké panely, na výšku spodní lišta jako na telefonu.
- **Důsledky:** Hranice tří panelů v `Layout.kt` se posunula na 1100 dp; od 1100 dp zůstávají tři panely. Napůl otevřená poloha se neřeší.

## D-054 – Remio jako productivity suite, první přibudou poznámky
- **Datum:** 2026-12-08
- **Stav:** Platné
- **Rozhodnutí:** Remio se rozšiřuje z úkolů na sadu nástrojů. První modul jsou poznámky ve stylu Outline (vzor vzhledu a chování, kód se nepřebírá). V první verzi jen web, do nativních aplikací později. Mezi moduly se přepíná v hlavičce postranního panelu, klikem na ikonu a název Remio.
- **Alternativy:** Samostatná aplikace, nasazení Outline vedle Remia, rovnou nativní klienty.
- **Důsledky:** Rozsah v PROJECT.md se rozšiřuje. Nativní klienty musí s poznámkami počítat později.

## D-055 – Poznámky: kolekce, složky a živá spolupráce
- **Datum:** 2026-12-08
- **Stav:** Platné
- **Rozhodnutí:** Obsah je uspořádaný jako kolekce > složky (vnořené) > poznámky. Stejnou poznámku může upravovat víc lidí naráz se slučováním textu a kurzory.
- **Alternativy:** Strom stránek jako v Outline, zámek pro jednoho pisatele, poslední zápis vyhrává.
- **Důsledky:** Text poznámky nejde přes LWW po polích (D-005), potřebuje vlastní slučování (CRDT).

## D-056 – Poznámky: sdílení a veřejné odkazy
- **Datum:** 2026-12-08
- **Stav:** Platné
- **Rozhodnutí:** S uživateli instance se sdílí kolekce nebo jednotlivá poznámka, s právem upravovat, nebo jen číst. Veřejný odkaz (poznámka nebo složka) je jen ke čtení, volitelně s heslem a koncem platnosti, a smí ho vytvořit i člen s právem úprav.
- **Alternativy:** Sdílení jen celých kolekcí, jen role člen, veřejné odkazy jen od vlastníka, úpravy bez účtu.
- **Důsledky:** Poznámky mají roli čtenáře navíc oproti seznamům úkolů (D-004). Veřejné stránky jsou nová neautentizovaná plocha útoku.

## D-057 – Poznámky: obsah a funkce první verze
- **Datum:** 2026-12-08
- **Stav:** Platné
- **Rozhodnutí:** Slash menu: nadpisy, seznamy, zaškrtávací seznamy, obrázky, tabulky, odkazy, přílohy, kód se zvýrazněním, citát, oddělovač, upozornění, rozbalovací sekce, vložení libovolné webové stránky. Dále fulltext, historie verzí, import a export Markdownu, odkazy mezi poznámkami se zpětnými odkazy, šablony, komentáře a zmínky. Emoji jen v textu poznámky, rozhraní zůstává na Tabler (D-046).
- **Alternativy:** Diagramy a vzorce (neřeší se v první verzi), vložení jen z pevného seznamu služeb.
- **Důsledky:** Vložení cizí stránky vyžaduje izolovaný iframe, jen https, zákaz vlastní adresy a úpravu CSP.

## D-058 – Poznámky: převod řádku na úkol
- **Datum:** 2026-12-08
- **Stav:** Platné
- **Rozhodnutí:** Zaškrtávací řádek je běžný text, příkazem se z něj udělá úkol ve vybraném seznamu a stav splnění je pak společný. Kdo nemá přístup do seznamu, vidí jen text a stav, termín ani seznam nevidí a zaškrtnout nemůže.
- **Alternativy:** Každé zaškrtávátko je úkol, žádné propojení, zaškrtnutí i bez přístupu do seznamu.
- **Důsledky:** Oprávnění seznamu se poznámkou neobchází.

## D-059 – Poznámky vydávat ve třech etapách
- **Datum:** 2026-12-08
- **Stav:** Platné
- **Rozhodnutí:** 1) kolekce, složky, editor, živá spolupráce, hledání, koš. 2) sdílení s lidmi a veřejné odkazy. 3) historie verzí, Markdown, komentáře, zpětné odkazy a šablony, úkoly z textu, vkládání webu.
- **Alternativy:** Jedno vydání se vším, veřejné odkazy až nakonec.
- **Důsledky:** Datový model etapy 1 musí počítat se sdílením a historií z dalších etap.

## D-060 – Poznámky: technický základ
- **Datum:** 2026-12-08
- **Stav:** Platné
- **Rozhodnutí:** Editor Tiptap (ProseMirror), slučování Yjs přes WebSocket na stávajícím serveru, stav dokumentů v Postgresu. Nová kolekce je soukromá. Smazání jde do koše na 30 dní (D-015, D-042). Soubory na disku s limitem 25 MB (D-008). Jednotlivě nasdílená poznámka je v sekci „Sdíleno se mnou“ a nasdílený uživatel ji nemůže zveřejnit. Veřejný odkaz zruší jeho autor, vlastník kolekce nebo admin; admin může veřejné odkazy vypnout a vidí jejich přehled.
- **Alternativy:** Vlastní slučování nad stávajícím syncem, obsah v souborech.
- **Důsledky:** Nové závislosti na webu i serveru, reverzní proxy musí propouštět WebSocket.

## D-061 – Poznámky: pravidla sdílení v etapě 2
- **Datum:** 2026-12-09
- **Stav:** Platné
- **Rozhodnutí:** Sdílí se kolekce nebo jednotlivá poznámka (ne složka samostatně); efektivní role je vyšší z role v kolekci a role na poznámce. Členy kolekce zve jen její vlastník, poznámku smí nasdílet vlastník i editor kolekce, bez potvrzení druhé strany; vlastník z kolekce neodchází, ostatní ano. Veřejný odkaz (token v databázi jen jako hash, heslo scrypt, stejné 404 pro vše neplatné) vytvoří vlastník a editor kolekce, ne nasdílený uživatel; ukazuje aktuální obsah jen ke čtení bez WebSocketu. Odkaz na složku a na poznámku v ní jsou nezávislé. Při změně přístupu se dotčená WebSocket spojení zavřou a přístup se vyhodnotí znovu.
- **Alternativy:** Pozvání s potvrzením, zvaní editory, veřejný snímek místo živého obsahu, sdílení složek.
- **Důsledky:** Nová tabulka `note_shares` a `note_links`, veřejný modul bez přihlášení vyžaduje omezení požadavků a před vydáním bezpečnostní audit. Detaily a kroky jsou v `docs/NOTES.md`.

## D-062 – Poznámky: vlastnosti a rozsah etapy 3
- **Datum:** 2026-12-09
- **Stav:** Platné
- **Rozhodnutí:** Poznámka má v hlavičce sbalitelný panel vlastností: systémové řádky (vytvořeno, změněno, autor, cesta, zpětné odkazy, slova) a vlastní vlastnosti (text, číslo, datum, zaškrtnutí, výběr, více výběrů, odkaz, uživatel, poznámka). Definice patří kolekci, hodnoty jsou v dokumentu poznámky (Yjs mapa `props`) a server je kopíruje do `note_docs.props`. Čtenář komentuje, historie se drží 24 h vše, 30 dní denně, rok týdně, vlastnosti se na veřejné stránce nezobrazují. Etapa 3 dále obsahuje historii verzí, odkazy a zpětné odkazy, zmínky, komentáře, šablony, úkol z textu (D-058), Markdown s YAML hlavičkou a vložení webu s přepínačem pro admina. Tabulkový pohled a filtry podle vlastností jsou etapa 4.
- **Alternativy:** Hodnoty v tabulce, definice globální pro uživatele, komentáře jen pro editory, tabulkový pohled už v etapě 3.
- **Důsledky:** Hodnoty vlastností se slučují a vracejí s historií a exportem zdarma. Smazání definice maže hodnoty ve všech poznámkách kolekce (potvrzení). Vložení webu uvolňuje CSP o `frame-src https:`.

## D-063 – Poznámky: správa vlastností v nastavení
- **Datum:** 2026-12-09
- **Stav:** Platné
- **Rozhodnutí:** Definici vlastnosti vlastní uživatel (`note_properties.owner_id`) a v nastavení (velký dialog se sidebarem Obecné, Úkoly, Poznámky) určí, zda platí ve všech jeho kolekcích (`is_global`), nebo v připojených (`note_property_collections`). Volby výběru jsou `{name, color}`, barva se vybírá míchátkem (paleta a odstín, sytost, světlost) a štítky jsou barevné jen při zapnutém `colored`. Přejmenování volby se přepíše ve všech poznámkách, změna typu je jen na slučitelný (text s URL, číslem, výběrem a štítky, výběr se štítky) a hodnoty se převedou. Výchozí hodnota se vyplní jen u nové poznámky (`@today`, `@author`). Měnit nebo mazat definici smí jen její vlastník, editor kolekce může z hlavičky novou vytvořit (patří vlastníkovi kolekce).
- **Alternativy:** Dialog z menu kolekce, volby bez přejmenování, libovolná změna typu se ztrátou hodnot, výchozí hodnota i pro šablony a stávající poznámky.
- **Důsledky:** Migrace 0015 a 0016 převedla stávající vlastnosti na vlastníka kolekce s vazbou na ni a volby na objekty. Přepis hodnot jde přes živý dokument (`live.edit`) a běží v požadavku, u tisíců poznámek bude pomalý. Globální vlastnost platí ve všech kolekcích, které její vlastník vlastní; členové sdílené kolekce ji vidí a vyplňují, ale nespravují.


## D-064 – Android: poznámky s nativním Yjs a editorem v Compose
- **Datum:** 2026-12-09
- **Stav:** Platné
- **Rozhodnutí:** Android klient edituje poznámky nativně, bez WebView. Yjs zajišťuje Yrs (Rust) přes UniFFI, nejdřív spike s `y-crdt/ykt` (načíst stav z webu, číst `XmlFragment`), když nestačí, vlastní tenký crate nad `yrs`. Vlastní klient protokolu Hocuspocus nad OkHttp WebSocket (token v hlavičce `Authorization`, `Origin` pak server nevyžaduje). Editor je v Compose, jeden `BasicTextField` na blok se mapováním na `Y.XmlText`, od první verze všech 14 typů bloků ze schématu webu. Stav Yjs se ukládá v Room a poznámky jdou psát offline, změny se po připojení slijí. Nativní knihovnu sestaví Gradle přes `cargo-ndk` (v repu jen zdroj) pro `arm64-v8a` a `x86_64`. Pořadí práce: prototyp, strom a koš, čtení a živá editace s vlastnostmi, soubory a odkazy a přítomnost, zbytek.
- **Alternativy:** WebView s Tiptapem z webu (doporučeno kvůli rozsahu a shodě schématu, zamítnuto majitelem), nativní editor nad vlastní reprezentací, zkompilovaná `.so` v repu.
- **Důsledky:** Největší riziko je shoda mapování bloků s Tiptapem, jinak se dokumenty rozbijí mezi klienty, proto sdílené testovací vektory s webem. Build potřebuje Rust a `cargo-ndk` lokálně i na runneru. Zralost vazeb pro `XmlFragment` je neověřená.
- **Stav implementace (2026-12-09):** Android má kroky 1 až 5 (strom, vlastnosti, soubory, přítomnost, historie, komentáře, sdílení, hledání, export a import) bez offline cache. Build mostu: Rust pinovaný souborem `rust-toolchain.toml`, `--locked`, ve vydání před podpisem.

## D-065 – Poznámky a přepínač aplikací na Apple zařízeních
- **Datum:** 2026-12-11
- **Stav:** Platné
- **Kontext:** Návrh iPad a iPhone obrazovek poznámek v artefaktu „remio – návrh“.
- **Rozhodnutí:** iPad má tři sloupce jako Apple Notes (kolekce a složky, seznam poznámek s náhledem, editor), iPhone totéž po jednotlivých obrazovkách. Mezi Úkoly a Poznámkami se přepíná klikem na „remio“ (jako D-054). Editor má Apple styl s bloky jako web: plovoucí sklené lišty (na iPadOS/iOS 26 systémový Liquid Glass), lišta nad klávesnicí, bez kreslení Apple Pencil. Vlastnosti jsou sbalené v řádku pod nadpisem. Barvy a písmo zůstávají jako u iPad obrazovek úkolů.
- **Alternativy:** Strom jako na webu, segmentový přepínač nebo spodní lišta, kreslení Pencil, jen slash menu, žlutý vzhled Apple Notes, panel vlastností vpravo.
- **Důsledky:** Apple klient potřebuje v seznamu poznámek náhled textu, který API stromu zatím nevrací.

## D-066 – Apple klient: projekt, stack a umístění
- **Datum:** 2026-12-11
- **Stav:** Platné
- **Kontext:** Začíná Apple klient (iPad, iPhone, později Mac). Před začátkem bylo nutné rozhodnout lokální DB a knihovny HLC, UUIDv7 a fractional index pro Swift.
- **Rozhodnutí:** Jeden Xcode projekt v `apple/` s jedním multiplatformním SwiftUI targetem (iOS a iPadOS 18, později nativní macOS 15 jako další destinace téhož targetu, ne Catalyst ani nový projekt). Projekt je běžný `.xcodeproj` se synchronizovanými složkami, sdílená logika (model, GRDB, sync, síť, parser opakování) je v lokálním Swift package `RemioCore` testovaném bez simulátoru (Swift Testing). Swift 6 se striktní souběžností, `@Observable`. Lokální DB je GRDB, jediná cizí závislost. HLC, UUIDv7, fractional index a opakování se píšou ručně podle serveru a webu s přenesenými testy (jako Android), API vrstva je ručně psaná nad `URLSession` s `Codable` podle `api/openapi.yaml` (jako Retrofit na Androidu). Přihlášení přes `ASWebAuthenticationSession` (OIDC PKCE, D-017), bez AppAuth. Bundle ID `cz.remio.app`, App Group `group.cz.remio`, účet Apple Developer na organizaci. Práce přímo v `main`.
- **Alternativy:** Catalyst nebo samostatný Mac projekt; SwiftData nebo Core Data; XcodeGen nebo Tuist; iOS 26 jako minimum; AppAuth-iOS a hotové knihovny; generovaný klient ze `swift-openapi-generator`.
- **Důsledky:** Na iOS 18 až 25 se místo Liquid Glass (D-065) použijí systémové materiály. Kód se píše tak, aby se přeložil i pro macOS. Poznámky (etapa 2) převezmou `yrs-bridge` přes UniFFI pro Swift. V PocketID je potřeba povolit redirect aplikace.

## D-067 – Apple: SF Symbols v rozhraní, Tabler u ikon seznamů
- **Datum:** 2026-12-11
- **Stav:** Platné
- **Kontext:** D-046 dovolovalo jen Tabler. SF Symbols se na Apple lépe škálují s Dynamic Type, váhou písma a Liquid Glass.
- **Rozhodnutí:** Ovládání Apple klienta (toolbar, swipe akce, menu, nastavení) používá SF Symbols. Ikony seznamů a kolekcí jsou data uživatele (pole `icon` s názvem Tabler) a zobrazují se z přibalené sady Tabler jako na Androidu, výběr ikony nabízí stejnou sadu.
- **Alternativy:** Tabler všude (D-046), mapovat názvy Tabler na SF Symbols.
- **Důsledky:** D-046 platí dál pro web a Android, pro Apple jen u ikon seznamů a kolekcí. Emoji se nepoužívají ani na Apple.

## D-068 – Apple: distribuce přes App Store
- **Datum:** 2026-12-11
- **Stav:** Platné, předvyplněná adresa a štítky soukromí nahrazeny D-074
- **Kontext:** Aplikace má být veřejně dostupná, takže musí projít App Review.
- **Rozhodnutí:** Veřejně v App Store, předtím TestFlight. Buildy nahrává majitel ručně z Xcode (Archive, upload), bez Apple jobu v `release.yml`. Pole adresy serveru je předvyplněné `remio.bitori.cz`, dá se změnit. App Review dostane demo účet v PocketID na ostrém serveru. Stránky zásad ochrany soukromí a podpory (`/privacy`, `/support`, česky a anglicky) servíruje server remio, takže je má každá instance; text schvaluje majitel. Privacy štítky: kontaktní údaje, obsah od uživatele, identifikátory zařízení pro push, bez sledování. Pouze HTTPS, takže `ITSAppUsesNonExemptEncryption = NO`.
- **Alternativy:** Jen TestFlight, unlisted App Store; Apple job v `release.yml` nebo Xcode Cloud; samostatná demo instance; prázdné pole adresy.
- **Důsledky:** Mění D-051 pro Apple: tag `apple-v…` ani Apple joby v `release.yml` nevzniknou, tag `v…` vydá jen server a Android. Recenzent pracuje na ostré instanci, demo účet se po review dá vyčistit. Vydání do App Store spouští jen majitel.

## D-069 – Smazání účtu v aplikaci
- **Datum:** 2026-12-11
- **Stav:** Platné
- **Kontext:** App Store (5.1.1(v)) vyžaduje smazání účtu přímo v aplikaci, která účet zakládá; remio účet zakládá automaticky po přihlášení přes PocketID. Server dosud nic takového neměl.
- **Rozhodnutí:** Nový `DELETE /me` smaže účet a osobní data hned (po potvrzení v aplikaci, je to nevratná akce). Sdílené seznamy a kolekce, které uživatel vlastní, přejdou na nejdéle připojeného člena, nesdílené se smažou. Totéž dostanou web a Android.
- **Alternativy:** Smazat i sdílené, žádost administrátorovi.
- **Důsledky:** Výjimka z koše (D-042) a z 30 dní tombstonů (D-015) se týká jen dat mazaného uživatele, ostatním klientům musí smazání dojít syncem. Poslední aktivní admin se smazat nesmí (jako `409 last_admin`). Přihlášení stejným účtem PocketID pak založí nový prázdný účet.

## D-070 – Naléhavé připomínky na Apple: AlarmKit
- **Datum:** 2026-12-11
- **Stav:** Platné
- **Kontext:** iOS 26 přinesl AlarmKit, skutečný alarm, který zvoní i v tichém režimu až do potvrzení a nepotřebuje entitlement Critical Alerts.
- **Rozhodnutí:** Na iOS a iPadOS 26 a novějších jdou naléhavé úkoly přes AlarmKit. Na iOS 18 až 25 time-sensitive notifikace a 5 opakování po 2 minutách, po potvrzení (Hotovo nebo otevření) se zbylé zruší. Žádost o Critical Alerts není nutná.
- **Alternativy:** AlarmKit i Critical Alerts, jen notifikace s Critical Alerts.
- **Důsledky:** Nahrazuje D-039. Opakování na starších systémech zabírá sloty z limitu 64. AlarmKit potřebuje vlastní souhlas uživatele a popis v `Info.plist`.

## D-071 – Apple klient: rozsah první verze
- **Datum:** 2026-12-11
- **Stav:** Platné, rozsah rozšířen D-073
- **Kontext:** Android šel nejdřív úkoly, pak poznámky.
- **Rozhodnutí:** Etapa 1 (iPad a iPhone): přihlášení, sync s SSE a tichým pushem, seznamy, úkoly se všemi poli, chytré seznamy, značky, podúkoly, připomínky a naléhavé, koš, hledání, nastavení, smazání účtu, sdílení seznamů a přiřazování, klávesové zkratky a drag & drop na iPadu, tmavý režim, Dynamic Type, VoiceOver a Reduce Motion, čeština a angličtina. Rozložení iPad-first podle artefaktu (D-040), iPhone jako kompaktní varianta. Etapa 2: poznámky (D-065). Potom Mac.
- **Alternativy:** Úkoly i poznámky naráz, jen úkoly.
- **Důsledky:** Chytré zadání, přílohy, widgety, App Intents, share extension (D-038) a zrcadlení do kalendáře (jako D-050) přijdou po první verzi. Testuje se v simulátoru a na iPadu a iPhonu majitele.

## D-072 – Místní účty přes Keycloak vedle PocketID
- **Datum:** 2026-12-11
- **Stav:** Nahrazeno D-075
- **Kontext:** Aplikace bude veřejně v App Store s předvyplněnou instancí majitele (D-068) a mají se přihlásit i lidé bez účtu v PocketID. PocketID umí jen passkeys a účty zakládá admin. Dosud platilo „místní účty a registrace později“.
- **Rozhodnutí:** Instance může mít víc OIDC poskytovatelů. Na instanci majitele zůstává PocketID pro majitele a nové účty se registrují v Keycloaku (e-mail a heslo s ověřením e-mailu, volitelně 2FA, bez přihlášení přes Google nebo Apple). Registrace je otevřená komukoli s ověřeným e-mailem. Přihlášení začíná e-mailem: remio podle svých uživatelů zjistí, u kterého poskytovatele účet je, a přesměruje tam; neznámý e-mail jde do registrace v Keycloaku. Uživatel se pozná podle dvojice vydavatel a `sub`, účty různých poskytovatelů se nespojují. Hesla remio nikdy nevidí. Provozovatel instance majitele je jeho organizace.
- **Alternativy:** Keycloak místo PocketID, účty přímo v serveru remio, dvě tlačítka nebo výběr poskytovatele, spojování účtů podle e-mailu, registrace jen pozvánkou, přihlášení přes Google a Apple.
- **Důsledky:** Změna schématu (`users` dostane vydavatele), `/auth/config` a přihlašovací obrazovky na webu, Androidu i Apple. Zjišťování poskytovatele podle e-mailu prozrazuje, zda účet existuje: odpověď musí být pro neznámý a cizí e-mail stejná a omezená rychlostí. Keycloak potřebuje paměť na serveru, SMTP pro ověřovací e-maily a vlastní vzhled v barvách remio. Otevřená registrace vyžaduje podmínky užití, zásady ochrany soukromí, ochranu proti zneužití a limity. Bez Google přihlášení se nevyžaduje Sign in with Apple (App Store 4.8). Je to první krok před Apple klientem (D-073).

## D-073 – Pořadí: účty, Apple klient, App Store
- **Datum:** 2026-12-11
- **Stav:** Platné, první krok upraven D-075 (místní účty místo Keycloaku)
- **Kontext:** D-072 a kontrola plánu a návrhu mění rozsah první Apple verze (D-071) a pořadí práce.
- **Rozhodnutí:** 1) Keycloak, přihlášení e-mailem a registrace (server, web, Android), 2) Apple klient, 3) App Store. První Apple verze (D-071) navíc obsahuje chytré zadání a přílohy. Chybějící Apple obrazovky (přihlášení e-mailem, registrace, oprávnění, nastavení se smazáním účtu, koš, hledání, prázdné stavy, stav synchronizace) se nejdřív dokreslí do artefaktu a majitel je schválí.
- **Alternativy:** Apple klient hned a účty souběžně.
- **Důsledky:** Apple klient začne později. PROJECT.md už nemá registraci cizích lidí mimo rozsah.

## D-074 – Placená aplikace jako podpora projektu, bez předvyplněného serveru
- **Datum:** 2026-12-11
- **Stav:** Placení nahrazeno D-078, službu pro cizí instance zavádí D-084 (push relay), bez předvyplněného serveru platí
- **Kontext:** Majitel zatím nechce provozovat službu pro cizí lidi. Placení má být forma podpory projektu.
- **Rozhodnutí:** Apple aplikace je v App Store placená jednorázovou cenou, bez nákupů v aplikaci a se všemi funkcemi. Universal Purchase: jeden nákup platí pro iPhone, iPad a později Mac (stejné bundle ID), Family Sharing je zapnuté. Android je v Google Play také placený, APK v GitHub Release zůstává zdarma, web je zdarma. Adresa serveru v aplikaci není předvyplněná (mění D-068), uživatel zadá svůj server. Provozovaná služba (cloud) v plánu není.
- **Alternativy:** Aplikace zdarma, Android zdarma.
- **Důsledky:** Popis v obchodech musí jasně říct, že aplikace potřebuje vlastní server remio, a odkázat na návod k instalaci, jinak hrozí špatná hodnocení a zamítnutí (App Store 2.3). Vývojář nesbírá žádná data (data jdou na server uživatele), štítek soukromí „Data Not Collected“, zásady ochrany soukromí to popíšou. App Review dostane v poznámkách adresu serveru majitele a demo účet. Potřeba Paid Applications Agreement (Apple) a obchodní účet v Google Play. Keycloak a registrace (D-072) zůstávají a jdou první (D-073).

## D-075 – Místní účty v remiu a obecný OIDC
- **Datum:** 2026-12-11
- **Stav:** Platné
- **Kontext:** Keycloak (D-072) by byl další povinná služba. Kdo provozuje vlastní server, má si sám vybrat, jestli chce PocketID, Keycloak, něco jiného, nebo jen účty v remiu.
- **Rozhodnutí:** Primární jsou místní účty přímo v remiu (e-mail a heslo). OIDC je volitelný a obecný: jeden poskytovatel z `.env` (`OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, nově `OIDC_NAME` pro text tlačítka); bez nich jen místní účty. Uživatel se pozná podle vydavatele a `sub` (OIDC) nebo podle e-mailu (místní). E-mail je unikátní napříč způsoby přihlášení, druhý účet se stejným e-mailem se nezaloží a uživatel dostane radu přihlásit se původním způsobem. OIDC uživatelům se e-mail ukládá při každém přihlášení (scope `email`).
  - **Přihlášení:** formulář e-mail a heslo pro místní účty a samostatné tlačítko „Přihlásit přes …“, když je OIDC nastavené. remio podle e-mailu nehádá, kam uživatele poslat. Odkaz „Vytvořit účet“, když je registrace zapnutá. Na webu, Androidu i Apple je formulář přímo v aplikaci. Když admin místní účty vypne, zůstane jen tlačítko OIDC.
  - **Registrace:** přepínač v administraci, výchozí vypnutá. Dokud nemá server žádného uživatele, je otevřená a první účet je admin. Admin zakládá účty pozvacím odkazem (e-mail a jméno, jednorázový, 7 dní), s SMTP přijde e-mailem, jinak ho admin zkopíruje.
  - **SMTP:** volitelné v `.env`. Ověření e-mailu před prvním přihlášením je přepínač v administraci (jde zapnout jen s SMTP). Zapomenuté heslo: s SMTP odkaz e-mailem, bez něj jednorázový odkaz od admina (24 h).
  - **Hesla:** Argon2id, minimálně 10 znaků, limit pokusů na účet i adresu a dočasné zablokování. Zatím bez TOTP a passkeys (kdo chce silnější ochranu, použije OIDC). Admin může místní účty vypnout jen při nastaveném OIDC a jen když je sám přihlášený přes OIDC, aby se nikdo nezamkl venku.
  - Tokeny a zařízení zůstávají podle D-017 (nativní klienty access a refresh token, web cookie).
  - **Provedení:** Argon2id přes `@node-rs/argon2` (Node 22 nemá Argon2 v `crypto`), SMTP přes `nodemailer`. Po 5 chybných heslech se na 15 minut zamkne jen dvojice účet a adresa klienta, celý účet až po 100 chybách za hodinu (aby cizí člověk nezamkl majitele), nad tím limit `AUTH_RATE_LIMIT_MAX` na adresu. Podrobnosti v [SERVER.md](SERVER.md).
- **Alternativy:** Keycloak vedle PocketID (D-072), více OIDC poskytovatelů, nejdřív e-mail a remio podle něj zvolí způsob přihlášení, TOTP nebo passkeys hned, první admin příkazem na serveru, pozvánka s heslem od admina, registrace vždy otevřená.
- **Důsledky:** Změna schématu `users` (vydavatel, e-mail, hash hesla, ověření), tabulka jednorázových tokenů (pozvánka, reset, ověření, ukládá se jen hash), nové `/auth/*` a administrace, změna přihlášení na webu, Androidu a v plánu Apple. Stávající uživatelé dostanou vydavatele z `OIDC_ISSUER`. Chybné přihlášení neodliší neznámý e-mail od špatného hesla, vše s limitem rychlosti. Registrace se stejným e-mailem to prozradit může, s ověřením e-mailu se tomu dá vyhnout. Kód hesel je bezpečnostně citlivý: testy a `security-audit` před nasazením. Nativní klienty: automatické vyplňování hesel funguje, ale bez associated domains (libovolná doména serveru) nenabídne iOS uložené heslo k doméně spolehlivě.

## D-076 – Apple: poznámky, editor v jednom UITextView a sdílený most Yrs
- **Datum:** 2026-12-12
- **Stav:** Platné
- **Kontext:** Začíná etapa 2 Apple klienta, poznámky (D-065, D-071). Android má editor po blocích (D-064) a most Yrs v `remio-android/yrs-bridge`. Seznam poznámek na Apple ukazuje náhled textu, který `/notes/tree` nevracel.
- **Rozhodnutí:** Editor na iPadu a iPhonu je jeden `UITextView` s TextKit 2 pro celou poznámku (jako Apple Notes: výběr přes více bloků, diktování, Writing Tools), bloky se mapují na `Y.XmlFragment` stejně jako na webu a Androidu. Most `yrs-bridge` se přesouvá do kořene repa a sdílí ho Android i Apple; pro Apple se z něj staví XCFramework skriptem (v repu jen zdroj, Mac potřebuje Rust). Server vrací ve stromu u poznámky krátký náhled textu a čas změny obsahu. Jinak platí D-064: vlastní klient Hocuspocus, offline stav Yjs v lokální DB, sdílené testovací vektory.
- **Alternativy:** Textové pole na blok jako Android; most ponechat v `remio-android/`; seznam jen s titulkem a datem.
- **Důsledky:** Mapování mezi jedním textem a stromem bloků je nejrizikovější část, potřebuje testy proti vektorům z webu. Gradle, testy a pomocné skripty Androidu odkazují na nové umístění mostu. Náhled ve stromu můžou převzít i web a Android.

## D-077 – Licence AGPL-3.0
- **Datum:** 2026-12-13
- **Stav:** Platné
- **Kontext:** Repo bylo veřejné bez licence, tedy formálně „všechna práva vyhrazena“. Majitel chce projekt jako open source a zároveň prodávat aplikace v obchodech (D-074).
- **Rozhodnutí:** Celé repo pod GNU AGPL v3 (`AGPL-3.0-only`), text v `LICENSE`, s výjimkou podle čl. 7 pro Firebase, Google Play services a systémové frameworky Applu v `LICENSE-EXCEPTION.md`. Vydavatel aplikací v obchodech je BMSL KV, s.r.o., vývojář a držitel práv Filip Šich. Podmínky použití aplikací byly v `TERMS.md`, D-078 je zrušilo.
- **Alternativy:** MIT nebo Apache 2.0 (dovolí uzavřené forky i hostovanou službu bez zveřejnění úprav), GPL-3.0 (nepokrývá provoz serveru přes síť).
- **Důsledky:** Kdo upravený server nebo aplikaci zpřístupní dalším, musí zveřejnit úpravy. Distribuce v App Storu je bez problému, dokud autorská práva drží majitel; cizí příspěvky pod AGPL by mohly kolidovat s podmínkami App Storu, proto před přijetím externích příspěvků zvážit CLA nebo jiný souhlas autora.

## D-078 – Aplikace zdarma, bez vlastních podmínek použití
- **Datum:** 2026-12-13
- **Stav:** Platné
- **Kontext:** Majitel si to rozmyslel a nechce aplikaci prodávat (mění D-074). Aplikace v Google Play ještě nebyla vydaná; z placené na zdarma jde kdykoli, ze zdarma na placenou v Google Play už nikdy.
- **Rozhodnutí:** Android v Google Play i Apple v App Storu zdarma, bez nákupů v aplikaci a bez reklam. Vlastní podmínky použití (`TERMS.md`) nejsou: aplikace se šíří pod AGPL-3.0 s výjimkou (D-077), jejíž články 15 a 16 vylučují záruku a odpovědnost, v App Storu navíc platí standardní licenční smlouva Applu. Vydavatel v obchodech je BMSL KV, s.r.o.
- **Alternativy:** Placená aplikace (D-074), podmínky použití i pro aplikaci zdarma.
- **Důsledky:** Odpadá platební profil v Google Play a Paid Applications Agreement u Applu. Popisy v obchodech říkají „zdarma a open source“. V Google Play už aplikaci nejde zpoplatnit; podporu by šlo přidat jen jako dobrovolný dar mimo aplikaci.

## D-079 – Android: ID aplikace `cz.remio.app`
- **Datum:** 2026-12-13
- **Stav:** Platné, mění `applicationId` z D-047
- **Kontext:** Záznam v Google Play je svázaný s ID `cz.remio.app` a to už nejde změnit. Android měl `cz.remio.android`.
- **Rozhodnutí:** `applicationId` a schéma přihlášení OIDC jsou `cz.remio.app` (redirect `cz.remio.app:/oauth`), stejné ID jako Apple. `namespace` a balíčky Kotlinu zůstávají `cz.remio.android`. Stará aplikace `cz.remio.android` se ve Firebase i v PocketID ruší.
- **Alternativy:** Nová aplikace v Play Console s ID `cz.remio.android`.
- **Důsledky:** APK do 1.0.0 nejdou aktualizovat na novou verzi, je to jiná aplikace: odinstalovat a přihlásit znovu, staré přestanou dostávat push. `google-services.json` v secretu `ANDROID_GOOGLE_SERVICES_JSON` musí obsahovat `cz.remio.app`.

## D-080 – Apple poznámky: první řádek podle stylu, nová poznámka začíná Nadpisem 1
- **Datum:** 2026-12-13
- **Stav:** Platné
- **Kontext:** Apple kreslil první odstavec poznámky vždy jako velký titulek, ať měl jakýkoli styl, takže volba stylu na prvním řádku neměla viditelný účinek. Web první řádek kreslí podle jeho stylu.
- **Rozhodnutí:** První řádek se na Apple řídí svým stylem jako ostatní. Titulkem je Nadpis 1 (velký tučný), nová poznámka začíná prázdným Nadpisem 1 a Enter za ním pokračuje textem, jako v Apple Notes. Název poznámky ve stromu se dál bere z prvního řádku.
- **Alternativy:** První řádek jako titulek, jen pokud je to obyčejný text; titulek vždy bez ohledu na styl (dosavadní stav).
- **Důsledky:** Starší poznámky s prvním řádkem jako obyčejný text ho mají na Apple malým písmem, stačí mu dát Nadpis 1. Nadpisy 2 a 3 jsou o stupeň větší než dřív. Položka seznamu začíná vždy odstavcem, nadpis se při převodu na seznam změní na text. Web a Android novou poznámku zatím začínají odstavcem.

## D-081 – Mac: distribuce přes GitHub (DMG se Sparkle) i App Store
- **Datum:** 2026-12-13
- **Stav:** Platné, upřesňuje D-066, D-068 a D-051
- **Kontext:** Začíná aplikace pro Mac, nativní macOS 15 ve stejném targetu jako iPad a iPhone (D-066). Majitel ji chce nabídnout i lidem mimo App Store a verze mimo obchod se má sama aktualizovat.
- **Rozhodnutí:** Mac aplikace jde dvěma cestami. Do Mac App Storu ručně z Xcode (Universal Purchase se stejným bundle `cz.remio.app`, zdarma podle D-078). Jako DMG podepsaný Developer ID a notarizovaný, který staví `release.yml` na GitHubu (veřejné repo, macOS runner zdarma) jako job `mac` po schválení v environmentu `release`. Vydání pro Mac spouští jen tag `mac-vX.Y.Z`, tag `vX.Y.Z` Mac nevydává. Verze z DMG se aktualizuje přes Sparkle 2 (appcast a podpis EdDSA jako soubory v GitHub Release, soukromý klíč v secrets environmentu `release`). Sparkle je jen v buildu pro DMG (vlastní konfigurace), build pro App Store ho neobsahuje. Obě verze mají sandbox a stejná oprávnění.
- **Alternativy:** Jen App Store; jen DMG; DMG ze skriptu na Macu majitele a ruční nahrání; bez aktualizací nebo jen upozornění na novou verzi; Mac i s tagem `vX.Y.Z`.
- **Důsledky:** Sparkle je druhá cizí závislost vedle GRDB (mění D-066). Dva podpisy (Apple Distribution a Developer ID) a profil Developer ID s push, aby oznámení došla i verzi z DMG; certifikát Developer ID, přístup k notarizaci a klíč Sparkle jsou secrets v `release`. Ruleset na tagy a pravidlo environmentu `release` (dnes jen `v*`) musí v GitHub UI pokrýt i `mac-v*`. Job potřebuje Rust kvůli `yrs-bridge` a Xcode, které runner má. Pro zkušební běh podepsaný týmem musí být Mac zaregistrovaný ve vývojářském účtu.

## D-082 – Mac: rozsah a chování aplikace
- **Datum:** 2026-12-13
- **Stav:** Platné
- **Kontext:** Před stavbou Mac aplikace bylo potřeba ujasnit rozsah, vzhled a chování, které iPad a iPhone nemají.
- **Rozhodnutí:** Mac se staví souběžně s vydáním iOS a vydá se spolu s ním (Universal Purchase). První verze má úkoly i poznámky. Vzhled se nejdřív dokreslí do artefaktu podle Apple HIG (rozložení iPadu s nativními prvky macOS), teprve potom se staví. Editor poznámek: logika z iOS editoru se vytáhne do sdíleného jádra nad TextKit 2, `UITextView` a `NSTextView` jsou jen tenké obaly. Více oken: seznam i poznámku jde otevřít v samostatném okně. Chování po zavření posledního okna je volba v nastavení: běží dál v Docku (výchozí), jen ikona v liště nahoře, nebo se ukončí. Ikona v liště má rychlé zadání úkolu (chytré zadání), dnešní a prošlé úkoly s odškrtnutím, Otevřít okno a Ukončit a počet úkolů na dnes u ikony. Globální zkratka pro rychlé zadání odkudkoli, nastavitelná, výchozí vypnutá. Spuštění po přihlášení k Macu jako volba v nastavení, výchozí vypnuté, nabídne se při volbě ikony v liště. Naléhavé připomínky jako na iOS bez AlarmKitu (časově citlivé oznámení 5× po 2 minutách, D-070) a navíc, když aplikace běží, plovoucí okno se zvukem nad ostatními, dokud ho uživatel nezavře nebo neodloží.
- **Alternativy:** Mac až po vydání iOS; první verze jen s úkoly; stavět bez návrhu; samostatný Mac editor; jedno okno; pevné chování po zavření okna.
- **Důsledky:** Úprava iOS editoru kvůli sdílenému jádru se musí znovu ověřit na iPadu a iPhonu. Globální zkratka a okno alarmu jsou jen pro Mac. Okno alarmu se ukáže jen při běžící aplikaci, jinak zbývá opakované oznámení.

## D-083 – Mac: klávesy stylů poznámek jako Apple Notes
- **Datum:** 2026-12-14
- **Stav:** Platné
- **Kontext:** Návrh dával stylům ⇧⌘1 až ⇧⌘3 a ⇧⌘0, ale ⇧⌘3 si bere macOS na snímek obrazovky, takže Nadpis 3 by klávesou nikdy nešel.
- **Rozhodnutí:** Nabídka Formát má klávesy jako Apple Notes: Nadpis 1 ⇧⌘T, Nadpis 2 ⇧⌘H, Nadpis 3 ⇧⌘J, Text ⇧⌘B, Kód ⇧⌘M, Odrážky ⇧⌘7, Číslovaný seznam ⇧⌘9, Zaškrtávací seznam ⇧⌘L, Citát ⌘', Upozornění ⇧⌘U (Apple Notes ho nemá).
- **Alternativy:** ⌥⌘1 až ⌥⌘3 jako v Pages (⌥⌘1 a ⌥⌘2 už přepínají Úkoly a Poznámky); jen Nadpis 3 na jinou klávesu.
- **Důsledky:** Návrh MacPoznamkyStyly je upravený. Nová zkratka v aplikaci nesmí brát klávesy, které si bere macOS (⇧⌘3, ⇧⌘4, ⇧⌘5 a další).

## D-084 – Push pro self-hosted instance přes relay
- **Datum:** 2026-12-14
- **Stav:** Platné
- **Kontext:** Aplikace bude v App Store a na Google Play. Push token oficiálního buildu patří bundle ID a Firebase projektu majitele, takže cizí self-hosted server na něj bez klíčů majitele push nepošle. Klíče rozdávat nejde.
- **Rozhodnutí:**
  - **Relay:** samostatná služba majitele mimo toto repo drží klíče APNs a FCM oficiálních buildů. Server se k ní připojuje tokenem v `.env` (`PUSH_RELAY_TOKEN`, jeden na server).
  - **Registr zařízení:** zařízení registruje server, ne aplikace. Aplikace posílá token na svůj server jako dnes (`PUT /me/devices/{id}/push-token`), server ho zaregistruje na relay a uloží si neprůhledné ID. Odhlášení zařízení ho na relay smaže, neplatný token relay smaže a nahlásí.
  - **Volba cesty na instanci, zvlášť pro APNs a FCM:** vlastní klíče (`APNS_*`, `FCM_SERVICE_ACCOUNT_FILE`) mají přednost, jinak relay (když je token v `.env`), jinak bez pushe. Vlastní klíče fungují jen s vlastním buildem aplikace.
  - **UnifiedPush:** Android podporuje vedle FCM i UnifiedPush (např. ntfy), server posílá na endpoint přímo, bez relay. Endpoint jen `https` a veřejné adresy (kontrola po DNS resolve kvůli SSRF), výjimky v `.env` (např. `UNIFIEDPUSH_ALLOW_HOSTS`).
- **Alternativy:** bez pushe pro cizí instance, vlastní build pro každého self-hostera, relay jako součást serveru remio, registrace zařízení přímo z aplikace.
- **Důsledky:** Notifikace v publikovaných aplikacích fungují u vlastního serveru jen přes relay, na Androidu také přes UnifiedPush. Na serveru je relay zapojený (2026-12-14): tabulka `relay_devices` převádí push token na id na relay, registrace při prvním pushi, úloha `relay-sweep` odregistruje tokeny zařízení, která už nejsou aktivní. Výpadek relay zpozdí jen sync, připomínky jsou lokální (D-006). Stav relay je v `/admin/stats` vedle apns a fcm.

## D-085 – Prezentační web na GitHub Pages
- **Datum:** 2026-12-14
- **Stav:** Platné
- **Kontext:** remio potřebuje veřejnou stránku s představením aplikace, stažením a odkazem na GitHub. Repo je veřejné, takže GitHub Pages jsou zdarma.
- **Rozhodnutí:** Statická stránka v `site/` (HTML, CSS, malý JS, bez frameworku a bez buildu závislostí), adresa `https://lufigo.github.io/remio/` (`remio.github.io` je obsazené). Publikum jsou self-hosteři: hlavní výzva Stáhnout sjede na Platformy, druhá Hostuj si sám. Čeština a angličtina v jedné stránce (výchozí podle prohlížeče, volba se pamatuje), světlý a tmavý režim podle systému. Vzhled navazuje na web aplikace, návrh je v artefaktu „remio – landing page“. Screenshoty v `site/shots/<cs|en>/<light|dark>/` se fotí ze smyšlených dat. Verze, data vydání a odkaz na APK doplní při buildu `site/build.py` z GitHub Releases. Google Play, App Store a Mac ukazují štítek Brzy, dokud repozitářová proměnná `PLAY_URL`, `APPSTORE_URL` nebo `MAC_URL` nemá odkaz. Analytika jen bez cookies přes GoatCounter (proměnná `GOATCOUNTER`, prázdná = žádná). Nasazuje workflow `pages.yml` při změně `site/` v `main`, po zveřejnění vydání a ručně, jen s oficiálními akcemi připnutými na SHA (D-045).
- **Alternativy:** vlastní subdoména na bitori.cz, samostatné repo, větev `gh-pages`, APK jako hlavní tlačítko v hlavičce, číslo verze načítané v prohlížeči z GitHub API, Plausible, bez analytiky.
- **Důsledky:** V nastavení repa musí být Pages se zdrojem GitHub Actions. Na GitHubu tak běží druhý workflow vedle `release.yml`. Až bude aplikace v obchodech, patří místo vlastních tlačítek oficiální odznaky Google Play a App Store. Po větší změně UI je potřeba screenshoty nafotit znovu.

## D-086 – UnifiedPush na Androidu
- **Datum:** 2026-12-14
- **Stav:** Platné
- **Kontext:** Telefony bez Play služeb (GrapheneOS, /e/OS) nedostanou FCM a self-hoster nemusí chtít Google ani relay (D-084).
- **Rozhodnutí:** Android umí vedle FCM i UnifiedPush (distributor jako ntfy). Volí automaticky: s Play službami FCM, bez nich UnifiedPush, pokud je nainstalovaný distributor. V nastavení jde UnifiedPush zvolit i s Play službami a vybrat distributora. Server posílá na endpoint přímo, nikdy přes relay. Zprávy jsou šifrované podle Web Push (RFC 8291, aes128gcm) a podepsané VAPID (RFC 8292). VAPID klíč si server vygeneruje při prvním použití do `app_settings`, aplikace si veřejný klíč stáhne ze serveru. Endpoint jen `https` a veřejné adresy (kontrola po DNS resolve, spojení na ověřenou adresu, bez přesměrování), výjimky v `UNIFIEDPUSH_ALLOW_HOSTS`. Upozornění na přiřazení zobrazí aplikace sama s textem ze zprávy.
- **Alternativy:** zprávy bez šifrování, UnifiedPush jen po ručním zapnutí, VAPID klíč v souboru v `secrets` (stejná bezpečnost, protože databáze už obsahuje endpointy a klíče zařízení, ale víc nastavování).
- **Důsledky:** VAPID klíč je i v zálohách databáze. Push token zařízení UnifiedPush je JSON s endpointem a klíči `p256dh` a `auth`. Opravit pád `Push.kt:31` bez Play služeb.

## D-087 – První verze v App Store s poznámkami a Macem
- **Datum:** 2026-12-19
- **Stav:** Platné
- **Kontext:** Apple klient i Mac jsou funkčně hotové včetně poznámek, poznámky byly zapnuté jen v Debug buildu. Push relay (D-084) dostává token zařízení, takže štítek „Data Not Collected“ už neplatí.
- **Rozhodnutí:** První odeslání do App Store obsahuje úkoly i poznámky na iPhonu, iPadu a Macu v jednom záznamu (Universal Purchase), `AppModel.notesEnabled` je `true` ve všech buildech. App Privacy přiznává jen Device ID (App Functionality, nepropojené s identitou, bez sledování), stejně jako `PrivacyInfo.xcprivacy` a `PRIVACY.md`. Marketingová adresa je prezentační web `https://lufigo.github.io/remio/`, podpora zůstává na GitHub Issues. Copyright `2026 Filip Šich`. Screenshoty: iPhone 7, iPad 4, Mac 3 na jazyk.
- **Alternativy:** první verze jen s úkoly a poznámky v aktualizaci, Mac až v další verzi, štítek „Data Not Collected“ s odůvodněním, že relay jen předává.
- **Důsledky:** Review vidí víc funkcí, demo účet musí mít poznámky (sdílenou, s checklistem a obrázkem). Před odesláním musí běžet GitHub Pages. Kdyby relay nikdy neběžela, štítek by šlo vrátit na Data Not Collected až v další verzi.

## D-088 – Mac z GitHubu: cíl Remio-DMG, appcast v pohyblivém vydání
- **Datum:** 2026-12-19
- **Stav:** Platné, upřesňuje D-081
- **Kontext:** D-081 chtěl Sparkle jen v buildu pro DMG a vydání Macu jen tagem `mac-vX.Y.Z`. Appcast potřebuje stálou adresu a stažitelný DMG, ale vydání jsou jinak koncepty a `releases/latest` ukazuje na vydání serveru a Androidu, které appcast nemá.
- **Rozhodnutí:** Sparkle 2.11.0 (přesná verze) je závislost jen druhého targetu `Remio-DMG` (stejné zdroje, podmínka kompilace `SPARKLE`, Hardened Runtime, vlastní Info.plist a entitlements, `Config/Remio-DMG-*`), target `Remio` pro App Store ho nemá. Aplikace čte appcast z `releases/download/mac-appcast/appcast.xml`, tedy z jednoho pohyblivého vydání `mac-appcast`, které job přepisuje. Vydání `mac-vX.Y.Z` vzniká jako koncept jako ostatní a majitel ho publikuje ručně, appcast je u něj jako soubor `appcast.xml`. Teprve publikování spustí `mac-feed.yml`, který appcast nahraje do `mac-appcast`, takže feed nikdy neukazuje na DMG v konceptu. Vydání z `mac-dmg.sh` se publikuje rovnou a skript nahraje appcast sám. Číslo buildu je `major*10000 + minor*100 + patch` z tagu, Sparkle podle něj srovnává. DMG se skládá z `hdiutil` bez cizích nástrojů, appcast je psaný v jobu, podpis dělá `sign_update` ze Sparkle.
- **Alternativy:** Sparkle v obou targetech (App Store ho odmítá), appcast na GitHub Pages (job by musel zapisovat do repa), `releases/latest` (ukazuje na vydání bez appcastu), DMG jako koncept (aktualizace by nešly stáhnout).
- **Důsledky:** Workflow vytvoří tag `mac-appcast`, ruleset na tagy ho nesmí blokovat. Environment `release` musí povolit `mac-v*`. Secrets: `MAC_CERT_P12_BASE64`, `MAC_CERT_PASSWORD`, `MAC_PROFILE_BASE64` (profil Developer ID s názvem `remio Developer ID` a push), `MAC_NOTARY_KEY_BASE64`, `MAC_NOTARY_KEY_ID`, `MAC_NOTARY_ISSUER`, `MAC_SPARKLE_ED_KEY`; proměnná `SPARKLE_PUBLIC_KEY`. Ztráta soukromého klíče Sparkle znamená, že už nejde vydat aktualizaci stávajícím instalacím.
