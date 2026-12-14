---
title: Účty a registrace
description: Místní účty, registrace, pozvánky, vypnutí místních účtů a zapomenuté heslo.
sidebar:
  order: 1
---

Všechno na této stránce nastavíte ve webové administraci v části **Přihlašování**.

## Místní účty

Místní účet je e-mail a heslo uložené přímo v remiu. Je to výchozí způsob přihlášení a funguje bez dalšího nastavování. Heslo musí mít aspoň 10 znaků.

Po několika špatných heslech za sebou server přihlašování z dané adresy na čas zablokuje. Přihlašovací stránka přitom neprozradí, jestli účet s tím e-mailem existuje.

## Registrace

Ve výchozím stavu je registrace **vypnutá**: účet si sám vytvoří jen úplně první uživatel (ten se stane administrátorem). Další lidi pak pozvete.

Přepínač **Otevřená registrace** umožní, aby si účet vytvořil kdokoli, kdo zná adresu serveru. Hodí se jen tehdy, když server není dostupný z internetu, nebo když registraci zapnete na chvíli.

Pokud máte nastavené [SMTP](../smtp/), můžete zapnout i **Ověřovat e-mail**. Nový uživatel pak dostane e-mailem odkaz a přihlásí se až po jeho otevření.

## Pozvánky

V části **Pozvat uživatele** zadejte e-mail (a případně jméno) a klikněte na **Vytvořit pozvánku**.

- **Se SMTP** odejde pozvánka e-mailem.
- **Bez SMTP** se odkaz ukáže jen jednou. Zkopírujte ho a pošlete pozvanému sami, třeba zprávou.

Odkaz platí 7 dní a jde použít jen jednou. Pozvaný si přes něj nastaví heslo a rovnou se přihlásí. Nevyužité pozvánky najdete v seznamu **Čekající pozvánky**, kde je můžete zrušit.

## Zapomenuté heslo

- **Se SMTP** si uživatel na přihlašovací stránce klikne na **Zapomenuté heslo?** a přijde mu odkaz na nové heslo.
- **Bez SMTP** vytvoří odkaz administrátor: v části **Uživatelé** u daného účtu tlačítkem **Odkaz na heslo**. Odkaz pak uživateli předá sám.

Odkaz platí 24 hodin. Po nastavení nového hesla se uživatel odhlásí na všech zařízeních.

## Vypnutí místních účtů

Pokud se všichni přihlašují přes [OIDC](../oidc/), můžete místní účty vypnout. Pak se nikdo nepřihlásí heslem a nikdo si nevytvoří místní účet.

Aby se nikdo nezamkl venku, platí dvě pojistky:

- místní účty jde vypnout, jen když je OIDC nastavené,
- a jen když jste v administraci sami přihlášení přes OIDC.

:::note
Zařízení, která už jsou přihlášená místním účtem, zůstanou po vypnutí přihlášená. Pokud to nechcete, odhlaste je v části **Zařízení**.
:::

## Blokování a administrátoři

V části **Uživatelé** můžete účet zablokovat (přihlášení přestane platit okamžitě) nebo z něj udělat administrátora. Aspoň jeden aktivní administrátor musí na serveru zůstat vždy.
