---
title: Volný čas a rezervace
description: Sdílení volného času, Najít čas pro schůzku a rezervační stránky, přes které si s vámi lidé domluví schůzku.
sidebar:
  order: 5
---

Volný čas, Najít čas a Rezervace najdete v panelu kalendáře v sekci **Plánování**.

## Volný čas

V **Volný čas** nastavíte, kdy jste k dispozici:

- **Sdílet volný čas** a **Obsazenost počítat z**: ze kterých kalendářů se bere obsazenost. Z událostí se bere jen čas, nikdy název ani místo.
- **Kdo vidí, kdy máte čas**: **Nikdo** (výchozí), nebo **Lidé na tomto serveru**. Ostatní uvidí jen obsazené úseky, bez názvů.
- **Pracovní doba** po dnech a **Časové pásmo**. Rezervační stránky nabízejí jen časy v pracovní době.

## Najít čas

V detailu události s účastníky zvolte **Najít čas**. Uvidíte obsazenost všech účastníků vedle sebe a tři návrhy, kdy mají všichni volno, na týden dopředu. **Použít** přesune událost na vybraný čas. U lidí, kteří volný čas nesdílejí, je napsáno **obsazenost neznámá**.

## Rezervační stránky

Rezervační stránka je odkaz, přes který si s vámi kdokoli, i bez účtu v remiu, zarezervuje schůzku ve volném čase. Pošlete ho e-mailem nebo dejte na web.

1. V **Rezervace** zvolte **Nový typ schůzky**.
2. Vyplňte název, **Délka**, místo (odkaz na hovor, telefon nebo adresa) a **Popis pro hosta**.
3. Volitelně přidejte **Otázky pro hosta**. Jméno a e-mail se ptá vždy.
4. V **Dostupnost** nastavte **Kdy** (podle Volného času, nebo vlastní doba), **Rezerva mezi schůzkami**, **Nejdřív** (jak dlouho předem), **Nejpozději** (jak daleko dopředu) a **Nejvýš za den**.
5. V **Potvrzení** zvolte, jestli rezervace platí hned, nebo **Schvaluji sám**, a jestli **Host může přesunout nebo zrušit** (a nejpozději kolik hodin předem).
6. Uložte a zkopírujte **Odkaz**.

Host na stránce vybere den a čas (ve svém časovém pásmu), vyplní jméno a e-mail a rezervuje. Událost se hned objeví ve vašem kalendáři a host dostane e-mail s pozvánkou do kalendáře a odkazem, přes který rezervaci přesune nebo zruší.

### Schvalování

Se zapnutým **Schvaluji sám** je čas do vašeho rozhodnutí blokovaný a žádost čeká v **Čekající žádosti** (počet je u položky Rezervace). U žádosti vidíte odpovědi hosta a zvolíte **Schválit**, **Navrhnout jiný čas…** (host dostane odkaz na výběr nového) nebo **Odmítnout…**.

### Víc hostitelů

V **Hostitelé** přidáte další lidi z remia. Nejdřív musí souhlasit a vybrat kalendář, do kterého jim rezervace přijdou. Do té doby se odkaz nedá použít. Typ schůzky má tři režimy:

- **Jen já**,
- **Všichni**: nabízí jen časy, kdy mají volno všichni hostitelé,
- **Střídání**: rezervace se střídají mezi hostiteli, dostane ji ten volný s nejmenším počtem rezervací.

### Odkaz a jeho výměna

**Vyměnit odkaz** zneplatní starý, třeba když se dostal, kam neměl. Rezervace, které už vznikly, zůstanou. Přepínač **Stránka zapnutá** stránku dočasně vypne.

### Limity

- Jedna adresa může mít u jednoho typu schůzky nejvýš 3 nadcházející rezervace.
- Jedna stránka přijme nejvýš 50 rezervací za 24 hodin a nejvýš 20 žádostí může čekat na schválení.
- Host přesune jednu rezervaci nejvýš třikrát, potom ji může už jen zrušit.

:::note
Rezervační stránky potřebují na serveru [SMTP](../../config/smtp/), protože každá rezervace posílá e-mail. Správce je může vypnout. Pak se v aplikaci ukáže upozornění a odkazy nikomu nefungují.
:::
