# remio – projekt

## Cíl
Remio se rozšiřuje na productivity suite, prvním dalším modulem jsou poznámky (D-054).

Jednoduchá a hezká aplikace na úkoly a připomínky ve stylu Apple Reminders, s vlastním serverem, který data ukládá a synchronizuje mezi všemi zařízeními.

## Pro koho
- Autor (Filip) – iPad je primární pro vzhled a rozložení (D-040), dále Android, Mac, později Windows a Linux (D-052).
- Malý okruh lidí (rodina, tým) na jedné self-hosted instanci, se sdílenými seznamy.

## Rozsah
- Úkoly: název, poznámky s URL, datum a čas připomínky (jediné datum úkolu, D-035), naléhavé, vlajka, priorita, opakování a konec opakování, předběžná připomínka, seznam, značky, podúkoly, přílohy.
- Seznamy (sdílené: vlastník + členové, přiřazování), značky s barvami, smart seznamy Dnes, Naplánované, Vše, Naléhavé, Vyřízené.
- Offline-first sync mezi zařízeními, automatický i ruční.
- Webový klient a administrace (uživatelé, stav systému a zálohy, zařízení).
- Rychlé zadání přirozeným jazykem, widgety, share extension.
- UI česky a anglicky.
- Poznámky (D-054 až D-060, web a Android), viz [NOTES.md](NOTES.md).
- Místní účty v remiu a volitelný OIDC poskytovatel (D-075).

## Mimo rozsah
- Veřejná multi-tenant služba (zatím).
- End-to-end šifrování a pinning certifikátů (stačí TLS, D-022).
- Plně offline webový klient (web je online s cache).
- Role jemnější než vlastník/člen u seznamů úkolů (poznámky mají i čtenáře, D-056).
- Import z Apple Reminders (zatím nerozhodnuto).

## Stakeholdeři
| Kdo | Role | Zájem |
|---|---|---|
| Filip | Zadavatel, vývojář, hlavní uživatel | Jednoduchá, rychlá a spolehlivá náhrada Apple Reminders pod vlastní kontrolou |

## Úspěch poznáme podle
- Připomínky spolehlivě zazní na všech zařízeních včetně offline.
- Změna na jednom zařízení se objeví na ostatních bez ručního zásahu.
- Použitelný iPad klient s ovládáním srovnatelným s Apple Reminders. _(doplnit měřitelná kritéria)_

## Omezení
- Self-hosted, přihlášení přes PocketID, komunikace jen přes HTTPS.
- Push vyžaduje placený Apple Developer účet a Google/Firebase projekt (uživatel má nebo pořídí).
- iOS limit 64 lokálních notifikací.

## Slovníček
- **Připomínka** – datum a čas, kdy zazní notifikace (primární).
- **Naléhavé** – hlasitý alarm přerušující tichý režim.
- **Floating time** – čas bez pevného pásma, 12:00 je vždy 12:00 tam, kde je uživatel.
- **Tombstone** – záznam o smazání pro sync.
