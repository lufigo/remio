---
title: Soukromí a licence
description: Kde jsou vaše data uložená, kdo k nim má přístup a pod jakou licencí remio vychází.
sidebar:
  order: 3
---

## Kde jsou vaše data

remio běží na vlastním serveru. Účet, úkoly, poznámky, přílohy i komentáře jsou uložené jen na serveru remio, ke kterému se přihlašujete. Ten server provozujete vy, nebo někdo, koho jste si vybrali (člen rodiny, firma, spolek). Za data na něm odpovídá jeho provozovatel. Každý server zveřejňuje vlastní zásady na adrese `/privacy`.

Aplikace si drží kopii vašich dat i v zařízení, aby fungovaly offline a připomínky zazněly bez připojení. Přihlašovací údaje jsou v zařízení uložené šifrovaně.

## Co vidí vydavatel aplikací

Nic z vašeho obsahu. Aplikace komunikují jen s vaším serverem, a to jen šifrovaně přes HTTPS. Nemají reklamy, analytiku ani sledování.

Jedinou výjimkou jsou upozornění (push). Pokud váš server používá [push relay](../../config/push-relay/), posílá přes něj jen anonymní pokyn „synchronizuj se“ nebo obecné oznámení bez názvu úkolu. Relay nevidí vaše úkoly, poznámky ani jména. Upozornění pak do zařízení doručí Apple nebo Google, stejně jako u jiných aplikací.

## Zásady ochrany osobních údajů

Zásady ochrany osobních údajů aplikací jsou zveřejněné na GitHubu: [PRIVACY.md](https://github.com/lufigo/remio/blob/main/PRIVACY.md). Popisují, jaká data aplikace zpracovávají, jaká oprávnění potřebují a jak smazat účet.

## Licence

remio je open source pod licencí **GNU AGPL v3** ([LICENSE](https://github.com/lufigo/remio/blob/main/LICENSE)). Prakticky to znamená:

- remio můžete zdarma používat, upravovat a šířit, i pro firmu.
- Kdo upravený server nebo aplikaci zpřístupní dalším lidem, musí jim zpřístupnit i upravený zdrojový kód.
- Software je bez záruky.

K licenci patří [výjimka](https://github.com/lufigo/remio/blob/main/LICENSE-EXCEPTION.md), která dovoluje propojit remio s knihovnami Firebase a Google Play services od Googlu a se systémovými knihovnami Applu.

## Aplikace v obchodech

Aplikace v App Storu a Google Play vydává společnost **BMSL KV, s.r.o.** Jsou zdarma, bez reklam a bez nákupů v aplikaci. Vlastní podmínky použití nemají, platí pro ně licence výše a v App Storu navíc standardní licenční smlouva Applu.

## Zdrojový kód

Veškerý zdrojový kód serveru, webu i aplikací je na GitHubu: [github.com/lufigo/remio](https://github.com/lufigo/remio).
