---
title: Sdílení a pozvánky
description: Sdílení kalendáře s rolemi, soukromé události, upozornění na změny, účastníci z remia a pozvánky e-mailem.
sidebar:
  order: 2
---

## Sdílení kalendáře

V nabídce kalendáře zvolte **Sdílení a nastavení**. Vlastník tu přidá lidi, kteří mají účet na stejném serveru, a každému nastaví roli:

| Role | Co člen může |
| --- | --- |
| **Upravuje** | přidávat, měnit a mazat události |
| **Čte** | vidět události se všemi podrobnostmi |
| **Obsazeno** (Vidí jen obsazenost) | vidět jen časy, bez názvů a dalších podrobností |

Pozvaný nic nepotvrzuje, kalendář uvidí hned. Člen může kalendář kdykoli opustit (**Opustit kalendář**). Zpět se dostane jen novým pozváním od vlastníka.

Každý člen si ve stejném panelu nastavuje i vlastní věci: výchozí připomínky a **Upozornit na změny**. Se zapnutým upozorněním dostanete push, když někdo jiný přidá, změní nebo smaže událost. Upozornění neobsahuje název události, jen počet změn.

## Soukromé události

Událost s přepínačem **Soukromá** ostatní členové vidí jako Obsazeno, bez názvu, místa a poznámek. Soukromou událost může měnit jen její autor nebo vlastník kalendáře.

## Účastníci z remia

V detailu události v sekci **Účastníci** pozvete lidi z remia (najdete je podle jména). Pozvaný nemusí být členem kalendáře:

- pozvánku uvidí v panelu kalendářů v části **Pozvánky** a dostane push,
- v detailu odpoví **Přijmout**, **Možná** nebo **Odmítnout**,
- v **Zobrazit v** si vybere, ve kterém svém kalendáři se událost ukáže (kvůli barvě a skrytí),
- připomínky si nastaví vlastní.

Událost mění jen organizátor a členové s rolí Upravuje. Pozvaní ji smějí měnit, jen když organizátor zapne **Účastníci mohou událost upravovat**.

## Pozvánky e-mailem

Do stejného pole jako lidi z remia můžete napsat i e-mailovou adresu. Host dostane e-mail s pozvánkou do kalendáře a odkazy **Přijmout**, **Možná** a **Odmítnout**. Odpověď uvidíte v seznamu účastníků. Když změníte čas, místo nebo opakování, nebo událost zrušíte, host dostane nový e-mail a jeho kalendář se upraví.

- Pozvánky jdou jen z místních kalendářů remia, nejvýš 50 hostů na událost.
- Server musí mít nastavené [SMTP](../../config/smtp/) a správce je nesmí vypnout.
- Jeden člověk pošle nejvýš 100 e-mailů za 24 hodin, jedna adresa dostane nejvýš 10.
- Jako odesílatel je uvedená adresa serveru s vaším jménem, odpověď půjde na váš e-mail (jen ověřený).
