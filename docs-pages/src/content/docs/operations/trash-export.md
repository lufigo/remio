---
title: Koš a export dat
description: Co se děje se smazanými položkami a jak si stáhnout svoje data.
sidebar:
  order: 4
---

## Koš

Smazaný úkol, seznam, kolekce, složka nebo poznámka nezmizí hned. Přesune se do koše a aplikace nabídne **Vrátit**. Z koše ji můžete obnovit ještě 30 dní (viz [Koš](../../tasks/trash/)).

Po 30 dnech server položku smaže natrvalo, včetně jejích příloh. Smazaný seznam si s sebou vezme i všechny své úkoly a přílohy.

Pro správce serveru:

- Úklid běží sám každých 6 hodin. V administraci na stránce **Zálohy a export** ho můžete spustit hned tlačítkem **Spustit úklid**. I tak smaže jen položky starší než 30 dní.
- Kolik položek čeká na úklid a kdy proběhne další, ukazuje **Přehled** v administraci (oddíl **Údržba**).
- Koš záměrně nejde vysypat dřív. Kdo něco smaže omylem, má vždy 30 dní na obnovu.
- Server také maže soubory, ke kterým v databázi nic nepatří (třeba po přerušeném nahrávání), pokud jsou starší než den.

Zařízení, které se se serverem nesynchronizovalo déle než 30 dní, si po připojení stáhne všechna data znovu. Nemusíte nic dělat, jen to chvíli trvá.

:::note
Smazání účtu koš nepoužívá. Data účtu zmizí hned a natrvalo. Viz [Připojení aplikace](../../apps/connect/).
:::

## Export pro uživatele

Ve webové aplikaci otevřete **Nastavení → Obecné** a klikněte na **Exportovat moje data**. Stáhne se ZIP s vašimi seznamy, úkoly a přílohami.

Poznámky se exportují zvlášť do Markdownu: u kolekce, složky nebo poznámky zvolte v nabídce **Exportovat do Markdownu**. Jde to na webu i v aplikacích. Víc v [Hledání a export poznámek](../../notes/search-export/).

## Export pro správce

V administraci na stránce **Zálohy a export**:

- **Úplný export** stáhne data všech uživatelů jako ZIP.
- **Export dat uživatele** stáhne data jednoho vybraného uživatele, například když o ně požádá a sám se nepřihlásí.

ZIP obsahuje soubor `data.json` a přílohy. Nejsou v něm přihlašovací tokeny ani identity od poskytovatele přihlášení (OIDC).

:::caution
Export slouží k přenosu dat jinam, **nenahrazuje zálohu**. Server z něj obnovit nejde. Na zálohy použijte `./ops/backup.sh`, viz [Zálohy a obnova](../backups/).
:::
