# remio – specifikace syncu

Návrh protokolu mezi klienty (Apple, Android, web) a serverem. Vychází z D-001, D-005, D-014, D-015, D-024 a z rozhodnutí D-028 až D-030. Je to první verze k připomínkování, ne hotové API.

## Principy
- Server je zdroj pravdy, klient pracuje nad lokální DB a změny posílá později.
- Konflikty se řeší po polích, vyhrává vyšší HLC značka (D-028).
- Push i pull jsou idempotentní, opakované odeslání nic nerozbije.
- Vše jede přes HTTPS (D-022), identita z tokenu zařízení (D-017).

## Identifikace a metadata záznamů
Každý synchronizovaný záznam (`list`, `task`, `tag`, `task_tag`, `attachment`, `completion`, `list_member`) má:

| Pole | Význam |
|---|---|
| `id` | UUIDv7 vytvořené na klientu (D-029) |
| `list_id` | seznam, podle kterého se řídí přístup (u `list` je to jeho `id`) |
| `fields` | hodnoty polí, každé s vlastní HLC značkou |
| `deleted_at` | tombstone (soft delete, D-015), také s HLC |
| `seq` | jen na serveru, rostoucí číslo poslední změny (D-030) |

## HLC značka
Formát `wallMs.counter.tag`, porovnává se jako trojice (nejdřív čas, potom čítač, potom značka kvůli deterministickému rozhodnutí). Značka je náhodné id instalace (Android `hlc_tag`, Apple `MetaKey.hlcTag`, web náhodné id záložky), nikdy id zařízení ze serveru: HLC vidí všichni členové sdíleného seznamu. Klient značku posouvá podle každé změny, kterou vidí, takže jeho hodiny se po syncu dorovnají. Server odmítne značku víc než 5 minut v budoucnosti (chyba `hlc_too_far_ahead`, klient po opravě hodin změnu pošle znovu).

## Push (klient → server)
`POST /sync/push`

```json
{
  "device_id": "…",
  "changes": [
    {
      "change_id": "uuidv7",
      "entity": "task",
      "id": "uuidv7",
      "list_id": "uuidv7",
      "fields": { "title": {"v": "Dobít O2", "hlc": "…"}, "remind_date": {"v": "2027-07-30", "hlc": "…"}, "remind_time": {"v": "12:00", "hlc": "…"} },
      "deleted": null
    }
  ]
}
```

- Dávka má nejvýše 500 změn a 1 MB.
- Pro každé pole server porovná HLC s uloženým. Vyšší značka pole přepíše, nižší se zahodí. Pokud se záznam změnil, dostane nové `seq`.
- `change_id` se ukládá (30 dní), takže opakované odeslání stejné dávky vrátí stejný výsledek a nic nezdvojí.
- Odpověď obsahuje u každé změny `applied`, `partial` (část polí prohrála) nebo `rejected` (např. bez oprávnění), u prohraných polí aktuální hodnotu. Klient si ji vezme při dalším pullu.
- Server ověřuje při každé změně členství uživatele v seznamu a platnost hodnot (validace na hranici důvěry).

## Pull (server → klient)
`GET /sync/pull?cursor=<seq>&limit=500`

- Vrací záznamy se `seq` vyšším než kurzor, jen z seznamů, ke kterým má uživatel přístup, seřazené podle `seq`. Záznam jde celý, s HLC všech polí.
- `next_cursor` je poslední `seq` v odpovědi, `has_more` říká, zda pokračovat.
- Vyřízené úkoly starší než 90 dní se do syncu nezahrnují (D-024). Dotažení: `GET /archive?list_id=&before=&limit=`.
- Kurzor starší než retence tombstonů (30 dní) vrátí `410 cursor_expired`, klient udělá plný resync od nuly a lokální záznamy nahraje znovu jen tehdy, když mají nepotvrzenou změnu ve frontě (D-037). Ostatní, které server nezná, smaže, protože je jiné zařízení smazalo a server je už fyzicky odstranil.
- Klient změny aplikuje stejným pravidlem po polích a ruší své nepotvrzené změny jen pokud je jiné pole vyšší.

## Sdílení a přístup
- Přidání do seznamu: server navýší `seq` všem záznamům seznamu, takže je nový člen dostane v dalším pullu.
- Odebrání nebo „Přestat sdílet“: server pošle záznam `list_removed`, klient lokálně smaže seznam i jeho úkoly a přílohy.
- Přiřazení (`assignee_id`) je obyčejné pole úkolu a po změně se spustí jednorázové oznámení (D-023).

## Konkrétní entity
- **Pořadí úkolů:** pole `position`, řetězec typu fractional index (vložení mezi dva záznamy nepřečísluje ostatní). Konflikty řeší LWW.
- **Podúkoly:** pole `parent_id`, jedna úroveň. Server odmítne vnoření hlouběji.
- **Značky úkolu:** samostatný záznam `task_tag` (`task_id` + `tag_id`) s tombstonem. Přidání i odebrání se tak slučuje, místo přepisu celé množiny.
- **Splnění a opakování:** splnění opakovaného úkolu je změna polí `remind_date`/`remind_time` na další výskyt plus záznam `completion` s UUIDv7 a unikátním klíčem (`task_id`, `occurrence_date`). Splní-li dva klienti totéž offline, druhý `completion` se jako duplicita zahodí a termín rozhodne LWW.
- **Přílohy:** metadata (`attachment`) putují syncem, soubor zvlášť přes `PUT /attachments/{id}` s kontrolním součtem (SHA-256). Do nahrání má příloha stav `pending`. Stahují se na vyžádání a limit je 25 MB (D-008).

## Automatický a ruční sync
- Automaticky: po změně na klientu (s krátkým zpožděním), při otevření aplikace, na SSE událost nebo tichý push (D-014).
- SSE `GET /sync/events` posílá jen `{seq}`. Klient podle něj spustí pull.
- Ručně: tažení seznamu dolů a tlačítko Synchronizovat. Provede push a potom pull dokola, dokud `has_more` není `false`.
- Indikace: tečka se stavem (synchronizováno / probíhá / čeká N změn / chyba).

## Připomínky po syncu
Po každém pullu klient přepočítá lokální notifikace pro nejbližší okno (iOS 64) a upraví ty, jejichž úkol se změnil nebo byl smazán (D-006). Přeplánování běží vždy jen jedno a poslední slovo má nejnovější plán, jinak by po splnění a vrácení úkolu starší plán (bez úkolu) mohl smazat právě naplánovanou připomínku. Vrácení naléhavého úkolu do 11 minut po jeho čase znovu spustí opakování alarmu; ostatní úkoly po svém čase už znovu neupozorní.

## Chyby a omezení
- 401 → obnovení tokenu, 403 → změna se zahodí a klient si stáhne aktuální stav.
- 429 → exponenciální čekání, dávky se neztrácejí.
- Plné uložiště serveru → přílohy odmítnuty, data v syncu pokračují.

## Upřesnění implementace (etapa 3)
- **Koš (D-042):** smazání (`deleted`) a obnova (`restored`) jsou dva registry „vyhrává novější HLC“, záznam je v koši, dokud je `deleted` novější. Push nese `deleted` nebo `restored` (nikdy obojí), pull obě značky. Obnova vrací stejný záznam, pole se slučují i v koši. Konečné je smazání až úklidem po 30 dnech, obnova pak vrátí `not_found`. Obnovit nejde podúkol bez živého rodiče, `task_tag` bez živého úkolu a značky, značku se zabraným názvem (`conflict`) ani cokoli v smazaném seznamu (nejdřív seznam).
- **Pořadí HLC:** čas, čítač (číselně), ID zařízení (řetězec). Server vrací `server_hlc` jako `<čas>.0000.srv`.
- **Serializace zápisů:** každá transakce, která přiděluje `seq`, drží stejný advisory lock, takže pořadí `seq` odpovídá pořadí commitů a kurzor nic nepřeskočí.
- **Vynucená pravidla:** `created_by`/`owner_id` nastaví server, `completed_by` musí být volající, `assignee_id` musí být člen seznamu, `task_tag.task_id/tag_id` a `completion.task_id` jsou po vytvoření neměnné, `completion` nejde mazat (`append_only`) a duplicita (`task_id`, `occurrence_date`) vrátí `rejected` s kódem `duplicate`.
- **Archiv (D-024):** `GET /archive?list_id=&before=&limit=` vrací vyřízené úkoly starší než 90 dní z členských seznamů, od nejnovějšího, `before` je `completed_at` posledního záznamu předchozí stránky, odpověď má `records` a `has_more`. Mimo kurzor, jen ke čtení. Web je ukazuje ve Vyřízených po „Načíst starší vyřízené“.
- **Členové (etapa 4):** přidání a odebrání jde přes `POST`/`DELETE /lists/{id}/members`, ne přes push. Přidání znovu označí `seq` všech živých záznamů seznamu, takže nový člen dostane vše od kurzoru 0. Odebrání nastaví tombstone členství, zapíše `list_removals` a vynuluje `assignee_id` odebraného (HLC serveru). Přes push může člen měnit jen `position` vlastního řádku `list_member`.
- **Přílohy (etapa 4):** metadata (`attachment`) jdou syncem, `status` (`pending`/`uploaded`) a `storage_key` řídí jen server (klientské zápisy `status` se odmítnou, `storage_key` se nikdy neposílá). Soubor jde přes `PUT /attachments/{id}`, server ověří velikost a SHA-256 podle metadat, při shodě nastaví `uploaded` a zvýší `seq`. Opakované nahrání hotové přílohy je no-op (204). Stažení vrací vždy `application/octet-stream` s `nosniff` a `attachment`, nečlenové dostanou 404.
- **`cursor_expired`:** server porovnává kurzor s `sync_state.purged_seq`, který nastaví úklid po 30 dnech (největší `seq` fyzicky smazaného tombstonu nebo `list_removals`, nikdy neklesá).

- **Okamžitost (etapa 5):** po každém zápisu server rozešle jen upozornění, nikdy data. Připojeným zařízením (SSE `GET /sync/events`) pošle `{seq}`, ostatním zařízením uživatele a členů seznamu tichý push (`content-available` / FCM `data`), nejvýš jeden za `PUSH_MIN_GAP_MS` (výchozí 30 s) na zařízení, změny v okně se spojí do jednoho opožděného. Tichý push zařízení, které změnu poslalo, přeskočí. SSE se zavře při vypršení access tokenu (klient se připojí s novým) a při odhlášení zařízení. Okna jednoho prohlížeče sdílí zařízení, každé má vlastní spojení (nejvýš 10 na uživatele) a `{seq}` dostanou i okna zařízení, které změnu poslalo. Při připojení přijde okamžitě aktuální `seq`, aby klient dohnal zmeškané. EventSource v prohlížeči neumí hlavičku Authorization, web bude používat cookie (etapa 6).
- **Přiřazení (D-023):** změna `assignee_id` na jiného uživatele pošle novému řešiteli jedno viditelné upozornění s obecným textem (bez názvu úkolu, cs/en podle `prefs.locale`), pokud nevypnul `notify_assigned`. Neplatný push token (APNs 410 / FCM 404) se smaže.

## Otevřené otázky
- Přesný formát `fields` v pullu: celý záznam, nebo jen změněná pole.
- Volba knihoven (fractional index, UUIDv7, HLC) na Swiftu, Kotlinu a TypeScriptu.
- Detailní chování při změně přiřazení a notifikacích mezi zařízeními.
- Jak testovat sync: simulátor více klientů s řízeným pořadím a hodinami (nutný test, viz AGENTS.md).
