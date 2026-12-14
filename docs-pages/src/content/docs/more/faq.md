---
title: Časté otázky
description: Krátké odpovědi na nejčastější otázky uživatelů a správců serveru.
sidebar:
  order: 2
---

## Pro správce

### Potřebuji vlastní doménu?

Prakticky ano. Aplikace se k serveru připojují jen šifrovaně přes HTTPS a platný certifikát se nejsnáz získá k doméně. Stačí i subdoména, třeba `remio.vasedomena.cz`. Postup je v [HTTPS](../../install/https/), požadavky v [Co je potřeba](../../install/requirements/).

### Může na jednom serveru být víc lidí?

Ano. Každý má vlastní účet a svá data, sdílí jen to, co sám nasdílí (seznamy úkolů, kolekce a poznámky). Účty zakládáte pozvánkou, otevřenou registrací nebo přihlášením přes OIDC, viz [Účty a registrace](../../config/accounts/).

### Musím používat push relay?

Ne. Bez relay remio funguje, jen aplikace na pozadí se o změnách od ostatních dozví později, až je otevřete nebo až se samy synchronizují. Připomínky zvoní vždy, protože si je plánuje přímo zařízení. Podrobnosti v [Push relay](../../config/push-relay/).

### Jak se přestěhovat na nový server?

Na starém serveru udělejte zálohu, na novém nainstalujte remio a zálohu obnovte ([Zálohy](../../operations/backups/)). Pokud zůstane stejná adresa serveru, aplikace nic nepoznají. Pokud se adresa změní, je potřeba se v aplikacích odhlásit a přihlásit k nové adrese. Před odhlášením nechte aplikace synchronizovat, aby se neztratily neodeslané změny.

### Je remio zdarma?

Ano. Server je open source a aplikace v App Storu i Google Play jsou zdarma, bez reklam a bez nákupů v aplikaci. Push relay má tarif zdarma, který domácnosti nebo malému týmu obvykle stačí. Více v [Soukromí a licence](../privacy-license/).

## Pro uživatele

### Funguje remio bez internetu?

Aplikace pro Android, iPhone, iPad a Mac ano. Úkoly můžete přidávat a upravovat offline, připomínky zazní i bez připojení a změny se odešlou, až bude spojení zpět. Do poznámek jde offline psát, ale nové poznámky a složky offline nevytvoříte. Webová aplikace potřebuje spojení se serverem.

### Co se stane, když server nejde?

Totéž co bez internetu: aplikace dál fungují se svou kopií dat a změny si podrží. Jakmile server zase běží, vše se srovná. Web mezitím ukáže hlášku, že se nemůže spojit se serverem, a změny neuloží.

### Proč mi upozornění chodí pozdě?

Nejčastější důvody:

- **Server nemá push** (ani relay, ani vlastní klíče). Pak se aplikace na pozadí o změně dozví až při otevření.
- **Android šetří baterii** a aplikaci na pozadí uspí. Povolte remiu neomezené využití baterie a přesné budíky.
- **iPhone a iPad** si najednou pamatují jen omezený počet naplánovaných upozornění, remio proto plánuje ty nejbližší. Občas aplikaci otevřete, aby si naplánovala další.

Další rady najdete v [Připomínkách](../../tasks/reminders/) a v [Řešení problémů](../../operations/troubleshooting/).

### Kde jsou moje data?

Jen na serveru, ke kterému se přihlašujete, a v kopii ve vašich zařízeních. Vydavatel aplikací k nim přístup nemá. Více v [Soukromí a licence](../privacy-license/).

### Jak smažu účet?

V aplikaci nebo na webu v nastavení účtu zvolte **Smazat účet**. Účet a vaše data se smažou hned. Sdílené seznamy a kolekce, které vlastníte, převezme jiný člen.
