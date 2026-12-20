---
title: Kalendář v jiných aplikacích
description: Připojení Apple Kalendáře, Thunderbirdu, DAVx⁵ a dalších aplikací přes CalDAV s heslem pro aplikace.
sidebar:
  order: 4
---

remio je i CalDAV server. Apple Kalendář a Připomínky, Thunderbird, DAVx⁵ (Android) a další aplikace se k němu připojí a uvidí vaše kalendáře i seznamy úkolů. Co v nich změníte, změní se v remiu, a naopak.

## Heslo pro aplikace

Aplikace se nepřihlašují vaším heslem, ale **heslem pro aplikace**. Každá aplikace má vlastní a můžete ho kdykoli zrušit. Funguje to stejně u účtů s heslem i s přihlášením přes OIDC.

1. Otevřete **Aplikace kalendáře**: na webu v Nastavení, v Androidu a na iPhonu v **Účet**, na Macu jako kartu v Nastavení.
2. Pojmenujte aplikaci (například „Kalendář na Macu“) a zvolte **Vytvořit heslo**.
3. Heslo vidíte jen teď. Zadejte ho v aplikaci místo hesla k účtu, spolu se **Serverem** a **Uživatelem** z části **Údaje pro připojení**.

V seznamu **Připojené aplikace** vidíte, kdy se která aplikace naposledy připojila, a heslo můžete **Zrušit**. Hesla zruší i odhlášení všech zařízení a zablokování účtu. Jeden účet má nejvýš 20 hesel.

## Profil pro Apple

Na iPhonu, iPadu a Macu je jednodušší **Profil pro Apple**. Nastaví Kalendář a Připomínky i s heslem. Na webu zvolte **Profil pro Apple** a otevřete odkaz na Apple zařízení (platí 10 minut), v aplikaci remio na zařízení zvolte **Nainstalovat profil**. Stažený profil pak nainstalujte v Nastavení zařízení.

## Thunderbird a DAVx⁵

Jako adresu zadejte adresu serveru (například `https://remio.example.com`), uživatele a heslo pro aplikace. Aplikace si kalendáře najdou samy přes `/.well-known/caldav`. Kdyby to nešlo, zadejte adresu `https://remio.example.com/dav/`.

## Co jde a co ne

- Kalendáře a seznamy úkolů se zakládají jen v remiu. V jiné aplikaci nový kalendář nevytvoříte.
- Barvy a pořadí kalendářů z jiné aplikace remio nepřebírá.
- Platí role ze sdílení: s rolí Čte si v jiné aplikaci změníte jen vlastní připomínky.
- Události, na které vás někdo pozval, jsou zatím vidět jen v remiu.
- Úkoly mají název, poznámky, datum, prioritu, splnění, opakování a připomínku. Přiřazení a přílohy se do jiných aplikací nepřenášejí.

Správce může CalDAV server vypnout pro celý server.
