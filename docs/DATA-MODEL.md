# remio – datový model (Postgres)

První návrh ke schválení. Vychází z D-001 až D-030 a ze `docs/SYNC.md`. Volby označené „návrh“ nejsou potvrzená rozhodnutí.

```mermaid
erDiagram
  users ||--o{ devices : má
  users ||--o{ list_members : je
  lists ||--o{ list_members : má
  lists ||--o{ tags : má
  lists ||--o{ tasks : obsahuje
  tasks ||--o{ tasks : podúkol
  tasks ||--o{ task_tags : má
  tags ||--o{ task_tags : označuje
  tasks ||--o{ completions : historie
  tasks ||--o{ attachments : má
  users ||--o{ tasks : řeší
```

## Společná pole synchronizovaných tabulek
Platí pro `lists`, `list_members`, `tags`, `tasks`, `task_tags`, `completions`, `attachments`.

| Sloupec | Typ | Poznámka |
|---|---|---|
| `id` | `uuid` PK | UUIDv7 z klienta (D-029) |
| `seq` | `bigint` not null | z jedné sekvence `change_seq`, přiřadí se při každém zápisu (D-030), index |
| `hlc` | `jsonb` not null | mapa `pole → HLC značka` (D-028), návrh |
| `deleted_at` | `timestamptz` null | tombstone (D-015) |
| `deleted_hlc` | `text` null | HLC smazání, kvůli sloučení smazání a úpravy |
| `restored_hlc` | `text` null | HLC obnovy z koše (D-042), záznam je v koši, dokud je `deleted_hlc` novější |
| `created_at` / `updated_at` | `timestamptz` | informativní, o pořadí rozhoduje HLC |

Výhoda `hlc jsonb`: přidání pole nemění schéma značek. Nevýhoda: nelze indexovat jednotlivé značky, což nikdo nepotřebuje.

## Tabulky

### `users`
| Sloupec | Typ | Poznámka |
|---|---|---|
| `id` | `uuid` PK | |
| `oidc_sub` | `text` unique | identita z PocketID |
| `display_name` | `text` | |
| `role` | `text` | `admin` nebo `user`, první přihlášený je admin (D-017) |
| `status` | `text` | `active`, `blocked` nebo `deleted` (anonymní záznam smazaného účtu, D-069) |
| `prefs` | `jsonb` | čas celodenních připomínek (výchozí 9:00), oznámení přiřazených, jazyk (D-009, D-023, D-026) |
| `created_at`, `last_seen_at` | `timestamptz` | |

Pozn.: e-mail se neukládá, dokud ho nepotřebuje funkce (pozvánky podle jména z PocketID).

### `devices`
`id`, `user_id`, `name`, `platform` (`ios`/`android`/`macos`/`web`), `app_version`, `push_provider` (`apns`/`fcm`/null), `push_token`, `refresh_token_hash`, `last_sync_at`, `last_seq` (poslední doručený kurzor, pro správu zařízení v administraci), `revoked_at`. Odhlášení zařízení nastaví `revoked_at`.

### `lists`
`id`, `owner_id`, `name`, `color`, `icon` (název ikony Tabler, např. `briefcase`, D-046), `position` (pořadí v bočním panelu, řetězec pro fractional index, osobní pořadí řeší tabulka `list_members`) + společná pole.

### `list_members`
`id`, `list_id`, `user_id`, `role` (`owner`/`member`, D-004), `position` (osobní pořadí seznamu u člena), `joined_at` + společná pole. Unikátní (`list_id`, `user_id`) mezi neprůběžně smazanými záznamy. Vlastník je i člen, aby oprávnění šla vždy přes jednu tabulku.

### `tags`
`id`, `list_id`, `name`, `color` + společná pole. Značky patří seznamu (D-013). Unikátní (`list_id`, `lower(name)`) mezi nesmazanými.

### `tasks`
| Sloupec | Typ | Poznámka |
|---|---|---|
| `list_id` | `uuid` | FK, přístup podle členství |
| `parent_id` | `uuid` null | podúkol, jen jedna úroveň (kontrola při zápisu) |
| `title` | `text` | |
| `notes` | `text` | poznámky s URL |
| `remind_date` | `date` null | datum připomínky, floating (D-009) |
| `remind_time` | `time` null | čas připomínky, null znamená celodenní (zazní v čase z `prefs`) |
| `early_offset_min` | `int` null | předběžná připomínka v minutách před, null žádná |
| `urgent` | `boolean` | alarm (D-011) |
| `flagged` | `boolean` | vlajka |
| `priority` | `smallint` | 0 žádná, 1 nízká, 2 střední, 3 vysoká |
| `repeat_rule` | `jsonb` null | viz níže |
| `assignee_id` | `uuid` null | FK `users`, musí být člen seznamu (D-023) |
| `position` | `text` | fractional index v rámci seznamu / nadřazeného úkolu |
| `completed_at` | `timestamptz` null | |
| `completed_by` | `uuid` null | |
| `created_by` | `uuid` | tvůrce, kvůli oznámení bez řešitele (D-023) |

Čas je schválně rozdělen na datum a čas bez pásma, aby „12:00 je vždy 12:00“ (D-009). Na zařízení se z toho skládá lokální okamžik.

`repeat_rule` (formát potvrzený webem, `web/src/lib/recurrence.ts`, vzor pro Swift a Kotlin):
```json
{ "freq": "day|week|month|year", "interval": 1, "weekdays": [1,3], "monthday": 30,
  "mode": "schedule|completion",
  "end": { "type": "never|date|count", "date": "2028-01-01", "count": 10 } }
```
Pravidla formátu: `weekdays` jsou ISO čísla (1 = pondělí až 7 = neděle) a smí být jen u `week`, `monthday` jen u `month`. `end.count` je počet výskytů, které ještě zbývají, včetně aktuálního (splněním posledního, `count` 1, úkol končí). `mode` `schedule` počítá další výskyt z původního termínu, `completion` od okamžiku splnění. Klient, který pravidlu nerozumí, úkol neposouvá a ukáže chybu.
Alternativa RRULE (RFC 5545) byla zamítnuta: vlastní JSON je jednodušší na Swiftu a Kotlinu.

### `task_tags`
`id`, `task_id`, `tag_id`, `list_id` + společná pole. Samostatný záznam s tombstonem, aby se přidání a odebrání značek slučovalo (viz SYNC.md). Unikátní (`task_id`, `tag_id`) mezi nesmazanými.

### `completions`
`id`, `task_id`, `list_id`, `occurrence_date`, `completed_at`, `completed_by` + společná pole. Unikátní (`task_id`, `occurrence_date`), proti duplicitě při souběžném splnění (D-010, D-024). Jen se přidává.

### `attachments`
`id`, `task_id`, `list_id`, `filename`, `mime`, `size_bytes`, `sha256`, `storage_key`, `status` (`pending`/`uploaded`), `uploaded_by` + společná pole. Soubor je na disku (D-008), `storage_key` je relativní cesta a nikdy se nebere od klienta.

## Pomocné tabulky (jen server)
- **`sync_changes`**: `change_id uuid` PK, `device_id`, `result jsonb`, `created_at`. Idempotence pushe (30 dní).
- **`list_removals`**: `id`, `list_id`, `user_id`, `seq`. Zdroj záznamů `list_removed` v pullu (SYNC.md).
- **`hlc_state`**: poslední HLC serveru.

## Indexy a přístup
- `seq` na každé synchronizované tabulce, pull čte z `list_members` pro dostupné seznamy.
- `tasks (list_id, position)` částečný `where deleted_at is null`.
- `tasks (assignee_id, remind_date)` pro smart seznamy a push.
- `tasks (list_id, completed_at)` pro archiv (D-024).
- Smart seznamy (Dnes, Naplánované, Vše, Naléhavé, Vyřízené) se počítají na klientech z lokální DB, server je neukládá.

## Úklid (D-015)
Denní úloha: smaže řádky s `deleted_at` starším než 30 dnů, jejich soubory na disku a záznamy `sync_changes` a `list_removals` starší než 30 dnů. Přílohy bez řádku v DB se hlídají zvlášť.

## Otevřené otázky
- `repeat_rule` jako vlastní JSON, nebo RRULE.
- Fyzické uložení `hlc` jako `jsonb` na řádku, nebo zvláštní sloupce k polím, která často konfliktují (`title`, `completed_at`, `remind_*`).
- Jestli `list_members.position` stačí pro osobní pořadí seznamů.
- Migrace: nástroj (např. Drizzle, Kysely, node-pg-migrate) rozhodnout při startu serveru.
