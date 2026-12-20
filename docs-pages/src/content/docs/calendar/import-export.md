---
title: Import, export a odběry
description: Soubory .ics, odkaz ICS pro jiné aplikace, odběr kalendáře z adresy, svátky a účet CalDAV.
sidebar:
  order: 3
---

## Import souboru .ics

Soubor `.ics` z jiného kalendáře (Google, Outlook, Apple) naimportujete z nabídky **Importovat soubor .ics…** (na Macu `⇧⌘I`), na webu, iPadu a Macu také přetažením souboru na kalendář.

Před uložením uvidíte náhled: kolik událostí je nových, změněných a beze změny, a případná varování. Události se párují podle UID, takže opakovaný import téhož souboru nic nezdvojí, jen změny přepíše. Hned po importu jde všechno nové vrátit tlačítkem **Vrátit**. Největší velikost souboru nastavuje správce (výchozí 20 MB).

## Odkaz ICS pro jiné aplikace

Vlastník kalendáře může v **Sdílení a nastavení** vytvořit **Odkaz ICS**. Přes něj kalendář odebírá jiná aplikace (Google Kalendář, Outlook, Apple Kalendář). Odebírající aplikace kalendář jen čte.

- Adresu vidíte jen při vytvoření, server ji neuchovává. Hned ji zkopírujte.
- **Podrobnost** volí mezi celými událostmi a **Jen obsazenost**. Soukromé události jsou v odkazu vždy jen jako obsazeno.
- **Vyměnit odkaz** zneplatní starý (třeba když se dostal, kam neměl). **Vypnout odkaz** ho zruší.

Kdo odkaz má, kalendář uvidí bez přihlášení. Správce může odkazy ICS vypnout pro celý server.

## Přidat kalendář zvenku

V panelu kalendářů zvolte **Přidat kalendář**:

- **Odebírat z adresy…**: adresa kalendáře ve formátu `.ics` (Google, iCloud, Outlook, rozvrhy). Server ji stahuje sám, ve výchozím stavu každou hodinu.
- **Svátky…**: státní svátky vybrané země (Česko, Slovensko, Polsko, Německo, Rakousko, Spojené království, USA). Další roky se doplní samy.
- **Připojit účet CalDAV…**: kalendáře z Nextcloudu, iCloudu, Fastmailu, Radicale a dalších. Zadejte adresu serveru, uživatele a heslo pro aplikace (ne hlavní heslo účtu) a vyberte kalendáře.

Odběry a svátky jsou jen ke čtení. Událost si z nich můžete zkopírovat do vlastního kalendáře volbou **Zkopírovat do**. Připomínky, název a barvu takového kalendáře měnit můžete.

Kalendáře CalDAV upravujete v remiu jako vlastní, i bez připojení. Server změny zapíše zpět. Když se stejná událost mezitím změní na obou stranách, vyhraje novější změna každého pole.

V nastavení kalendáře je sekce **Zdroj**: poslední synchronizace, případná chyba, interval obnovy, **Obnovit hned** nebo **Synchronizovat** a u CalDAV **Nové heslo aplikace** a **Odpojit účet**. Ikona u kalendáře ukáže, když synchronizace selhala. Události pak zůstanou, jak byly.

:::note
Adresu odběru a heslo k CalDAV uloží server šifrovaně a nikomu je neukáže. Server stahuje jen veřejné adresy přes `https`, ne adresy v místní síti.
:::
