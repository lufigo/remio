---
title: První přihlášení
description: Založení účtu administrátora a co najdete v administraci.
sidebar:
  order: 4
---

## Účet administrátora

Otevřete v prohlížeči adresu serveru. Dokud na serveru není žádný účet, nabídne web rovnou **Vytvořit účet** s upozorněním, že první účet bude administrátor.

1. Zadejte jméno, e-mail a heslo (aspoň 10 znaků).
2. Klikněte na **Vytvořit účet**. Jste přihlášení jako administrátor.

:::caution
Dokud na serveru není žádný účet, může si ho vytvořit kdokoli, kdo zná adresu, a stane se administrátorem. Proto si účet založte hned po spuštění serveru.
:::

Pokud máte nastavené [OIDC](../../config/oidc/), můžete se místo toho přihlásit přes poskytovatele identity. Administrátorem se stane ten, kdo se na serveru přihlásí jako první, ať už heslem, nebo přes OIDC.

Po prvním účtu je registrace pro ostatní vypnutá. Další lidi pozvete nebo registraci zapnete v administraci, viz [Účty a registrace](../../config/accounts/).

## Administrace

Administraci otevřete z nabídky webové aplikace položkou **Administrace**. Vidí ji jen administrátoři. Má tyto části:

| Část | K čemu slouží |
| --- | --- |
| **Přehled** | počty uživatelů, úkolů a příloh, místo na disku, stav služeb (databáze, přihlašování, push), poslední záloha a ruční spuštění úklidu |
| **Uživatelé** | seznam účtů, povýšení na administrátora, zablokování, odkaz na nové heslo |
| **Přihlašování** | místní účty, registrace, ověřování e-mailu a pozvánky |
| **Zařízení** | přihlášená zařízení a jejich odhlášení |
| **Veřejné odkazy** | přehled a zrušení veřejných odkazů na poznámky |
| **Zálohy a export** | export dat všech uživatelů nebo jednoho uživatele |

Na serveru musí vždy zůstat aspoň jeden aktivní administrátor. Další administrátory určíte v části **Uživatelé**.

Zablokování uživatele nebo odhlášení zařízení platí okamžitě. Podrobně v [Administrace](../../operations/admin/).
