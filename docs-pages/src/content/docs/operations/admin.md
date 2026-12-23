---
title: Administrace
description: Správa uživatelů, zařízení a stavu serveru ve webové aplikaci.
sidebar:
  order: 1
---

Administrace je součástí webové aplikace. Uvidí ji jen uživatelé s rolí administrátor. První účet na serveru je administrátor automaticky.

Otevřete ji tlačítkem **Administrace** dole v postranním panelu webu, nebo přímo na adrese `https://vas-server/#/admin`. Zpět do úkolů se vrátíte odkazem **Zpět do aplikace**.

## Přehled

Stránka **Přehled** ukazuje stav instance na jednom místě:

- **Uživatelé**: kolik jich je, z toho aktivních a zablokovaných.
- **Úkoly**: celkový počet a počet splněných.
- **Přílohy**: kolik místa zabírají a jakou část disku to je.
- **Poslední sync**: kdy, z jakého zařízení a kterého uživatele.
- **Stav služeb**: API a synchronizace, databáze, a poskytovatel přihlášení (OIDC). Každá služba má stav **V provozu**, **Pozor** nebo **Nedostupné**.
- **Upozornění**: jak server posílá upozornění (vlastní klíče, [push relay](../../config/push-relay/) nebo vypnuto), u relay tarif a limity, počty zařízení a odeslaných upozornění dnes a za 30 dní. Klíče a relay se ověřují jednou denně, tlačítkem **Ověřit teď** hned.
- **Údržba**: počet smazaných položek čekajících na vyčištění, termín nejbližšího úklidu, poslední úklid, **Poslední záloha** a verze serveru.

Pokud **Poslední záloha** ukazuje „nikdy“ nebo starý čas, zálohy neběží. Viz [Zálohy a obnova](../backups/).

## Uživatelé

Tabulka **Uživatelé** ukazuje u každého účtu e-mail, způsob přihlášení (heslo, OIDC), roli, počet seznamů a zařízení, poslední aktivitu a stav. U každého řádku jsou tlačítka:

- **Povýšit na admina** a **Odebrat admina**. Na serveru musí vždy zůstat aspoň jeden aktivní administrátor.
- **Zablokovat** a **Odblokovat**. Zablokování platí okamžitě: uživatel se odhlásí na všech zařízeních, otevřená spojení se zavřou a znovu se nepřihlásí, dokud ho neodblokujete. Jeho data zůstanou zachovaná.
- **Odkaz na heslo** (jen u účtů s heslem). Vytvoří jednorázový odkaz na nastavení nového hesla, platný 24 hodin. Hodí se, když server neposílá e-maily. Odkaz uživateli pošlete sami.

Tlačítkem **Pozvat uživatele** přejdete na stránku **Přihlašování**.

## Přihlašování

Tady nastavíte, jak se lidé k serveru přihlašují: místní účty (e-mail a heslo), otevřenou registraci, ověřování e-mailu a pozvánky. Podrobně v [Účty a registrace](../../config/accounts/).

## Zařízení

Seznam přihlášených zařízení všech uživatelů s verzí aplikace, způsobem push a časem posledního syncu. Tlačítkem **Odhlásit** zařízení odhlásíte. Při dalším spuštění se musí přihlásit znovu. Hodí se třeba při ztrátě telefonu.

## Veřejné odkazy

Přehled odkazů na poznámky a složky, které může otevřít kdokoli bez přihlášení. Jednotlivé odkazy můžete zrušit, nebo veřejné odkazy vypnout pro celý server.

## Kalendář

Vypínače a limity modulu Kalendář pro celý server:

- **Odkazy ICS**: zda vlastníci kalendářů smějí vytvářet odkazy pro jiné aplikace, a **Největší import** souboru .ics (výchozí 20 MB).
- **Kalendáře zvenku**: odběry z adresy a účty CalDAV, nejvýš kolik jich má jeden uživatel (výchozí 20) a jak často se smějí nejčastěji obnovovat (výchozí 15 minut).
- **CalDAV server**: připojení Apple Kalendáře, Thunderbirdu a dalších aplikací s hesly pro aplikace.
- **Pozvánky e-mailem**: e-maily hostům mimo remio, potřebují [SMTP](../../config/smtp/).
- **Najít čas**: zda lidé mohou vidět obsazenost ostatních.
- **Rezervační stránky**: veřejné stránky pro rezervaci schůzek, potřebují SMTP.

Vypnutí funkce nic nesmaže. Odkazy a stránky jen přestanou fungovat, dokud funkci znovu nezapnete.

## Zálohy a export

- **Úplný export**: data všech uživatelů jako ZIP.
- **Export dat uživatele**: data jednoho vybraného uživatele.
- **Spustit úklid**: hned smaže položky, které jsou v koši déle než 30 dní. Jinak úklid běží sám každých 6 hodin.

Samotné zálohy se z administrace spustit nedají, dělají se na serveru skriptem. Viz [Zálohy a obnova](../backups/) a [Koš a export dat](../trash-export/).
