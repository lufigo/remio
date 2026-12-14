---
title: Jak remio funguje
description: Server, aplikace, práce bez připojení, synchronizace a soukromí.
sidebar:
  order: 2
---

remio má dvě části: **server**, který běží u vás, a **aplikace**, které se k němu připojují.

## Server

Server uchovává účty, úkoly, poznámky a přílohy. Běží v Dockeru spolu s databází PostgreSQL. Na stejné adrese nabízí i webovou aplikaci a administraci.

Jeden server může používat celá domácnost nebo malý tým. Každý má vlastní účet a vidí jen svoje data a to, co mu někdo nasdílel.

## Aplikace pracují i bez připojení

Aplikace pro Android, iPhone, iPad a Mac si drží kopii vašich dat přímo v zařízení. Proto fungují i bez internetu:

- úkoly můžete přidávat, upravovat a odškrtávat offline,
- změny se uloží v zařízení a odešlou se na server, jakmile se připojení vrátí,
- některé akce u poznámek (třeba vytvoření nebo přesun poznámky) připojení potřebují.

Webová aplikace data v prohlížeči neukládá, potřebuje tedy připojení k serveru.

Když stejnou věc změníte na dvou zařízeních, server změny spojí. U úkolů vyhraje novější úprava každého pole zvlášť, takže se nepřepíše celý úkol. Poznámky se slučují po znacích, takže na nich může psát víc lidí současně.

## Živá synchronizace

Otevřená aplikace i web jsou se serverem ve spojení a změny od ostatních se objeví hned, bez obnovení stránky. Poznámky se upravují živě a vidíte i kurzory ostatních.

Aplikace, která běží na pozadí, se o změnách dozví přes upozornění (push). Bez nich se synchronizuje při příštím otevření. Více v části [Upozornění (push)](../../config/push/).

## Připomínky plánuje zařízení

Připomínky si plánuje přímo telefon nebo počítač. Zazvoní tedy i bez internetu a nezávisle na tom, jestli server zrovna běží nebo jestli máte nastavená upozornění push.

## Soukromí

- Všechna data jsou na vašem serveru: úkoly, poznámky, přílohy i účty.
- Spojení mezi aplikacemi a serverem je vždy šifrované (HTTPS).
- Pokud používáte [push relay](../../config/push-relay/), relay nevidí obsah vašich úkolů ani poznámek. Dostává jen pokyn „synchronizuj se“ nebo obecné oznámení bez názvu úkolu.
