---
title: Připojení aplikace
description: Jak připojit web nebo aplikaci k serveru, přihlásit se, odhlásit a smazat účet.
sidebar:
  order: 5
---

remio běží na vašem vlastním serveru (nebo na serveru někoho, kdo vám ho poskytl). Každou aplikaci k němu připojíte stejně.

## Adresa serveru

Adresu serveru vám dá ten, kdo ho spravuje, například `https://remio.example.com`.

- **Web**: adresu otevřete v prohlížeči.
- **Aplikace** (Android, iPhone, iPad, Mac): při prvním spuštění adresu zadejte do pole **Adresa serveru**. Na Androidu ji ověříte tlačítkem **Ověřit server**.

Spojení je vždy šifrované. Adresu bez `https://` aplikace odmítne.

## Přihlášení

Jaké možnosti uvidíte, záleží na nastavení serveru:

- **E-mail a heslo**: vyplňte a klepněte na **Přihlásit**.
- **Přihlásit přes …**: tlačítko s názvem poskytovatele přihlášení (OIDC), pokud ho správce nastavil. Otevře se přihlašovací stránka poskytovatele a po přihlášení se vrátíte do aplikace.
- **Nemáš účet? Vytvořit účet**: jen pokud správce zapnul registraci. Pokud server ověřuje e-maily, přijde vám odkaz a přihlásit se půjde až po kliknutí na něj.
- **Pozvánka**: pokud vás správce pozval, otevřete odkaz z pozvánky a účet si vytvořte tam.

První účet na novém serveru se stane administrátorem.

**Zapomenuté heslo?** Pokud server posílá e-maily, přijde vám odkaz na nové heslo, platný 24 hodin. Pokud e-maily neposílá, požádejte o odkaz správce. Vytvoří ho v [administraci](../../operations/admin/).

Nastavení přihlašování pro správce je v [Účty a registrace](../../config/accounts/).

## Odhlášení

| Kde | Postup |
|---|---|
| Web | klikněte na své jméno dole v postranním panelu → **Odhlásit** |
| Android | **Nastavení** → vaše jméno nahoře → **Odhlásit se** |
| iPhone a iPad | tlačítko **Účet** (ikona postavy) → **Odhlásit se** |
| Mac | **Nastavení** (⌘,) → **Účet** → **Odhlásit se…** |

Odhlášení smaže data uložená v zařízení. Změny, které se ještě neodeslaly na server, se mohou ztratit. Před odhlášením proto počkejte, až se aplikace synchronizuje.

## Smazání účtu

| Kde | Postup |
|---|---|
| Web | **Nastavení → Účet** → **Smazat účet…** |
| Android | **Nastavení** → vaše jméno nahoře → **Smazat účet** |
| iPhone a iPad | tlačítko **Účet** → **Smazat účet** |
| Mac | **Nastavení** (⌘,) → **Účet** → **Smazat účet…** |

U účtu s heslem smazání potvrdíte heslem. Co se stane:

- Účet a všechno, co patří jen vám (nesdílené seznamy s úkoly a přílohami, vaše kolekce poznámek), se ze serveru **hned a natrvalo** smaže. Nejde to do koše a nejde to vrátit.
- Sdílené seznamy a kolekce, které vlastníte, převezme jiný člen. Úkoly přiřazené vám zůstanou bez přiřazení.
- Všechna vaše zařízení se odhlásí.

:::tip
Před smazáním si můžete stáhnout svoje data. Na webu je v dialogu tlačítko **Nejdřív exportovat data**, viz také [Koš a export dat](../../operations/trash-export/).
:::

Pokud jste jediný administrátor serveru, účet smazat nejde. Nejdřív v administraci udělejte administrátorem někoho jiného.
