---
title: Upozornění přes push relay
description: Jak získat klíč k push relay, jaké má tarify a jak funguje.
sidebar:
  order: 5
---

## K čemu relay je

Aplikace remio z App Store a Google Play mohou dostávat upozornění (push) jen přes klíče vydavatele aplikace. Váš server tyto klíče nemá, a proto upozornění posílá přes **push relay**, službu vydavatele na adrese [push.remio.bitori.cz](https://push.remio.bitori.cz). Relay upozornění předá Applu nebo Googlu a ti je doručí do zařízení.

Díky upozorněním se aplikace synchronizuje hned, když se na serveru něco změní, třeba když vám někdo přiřadí úkol nebo upraví sdílený seznam. Dozvíte se to i tehdy, když aplikace zrovna neběží.

## Co když relay nepoužijete

Server funguje i bez relay, jen pomaleji přenáší změny:

- **Připomínky zvoní vždy.** Plánuje si je přímo zařízení a relay k nim není potřeba.
- Otevřená aplikace a web dostávají změny hned i bez relay.
- Aplikace na pozadí se o změnách dozví až při příštím otevření nebo při pravidelné synchronizaci.

Relay nepotřebujete, pokud máte vlastní klíče Applu nebo Googlu (například pro vlastní build aplikace). Ty mají vždy přednost. Telefony s Androidem bez služeb Google dostávají upozornění přes UnifiedPush (například aplikaci ntfy) přímo z vašeho serveru, také bez relay.

## Co relay vidí

Relay nevidí vaše úkoly, poznámky ani jména uživatelů. Server mu posílá jen pokyn „synchronizuj se“ nebo obecné oznámení „máte přiřazený úkol“ bez názvu úkolu. Aplikace si potom data stáhne přímo z vašeho serveru.

Relay eviduje jen e-mail vašeho účtu, vaše servery a anonymní adresy zařízení, na které upozornění doručuje.

## Jak získat klíč

1. Otevřete [push.remio.bitori.cz](https://push.remio.bitori.cz) a přihlaste se e-mailem. Heslo nepotřebujete, pošleme vám odkaz k přihlášení. Při prvním přihlášení se účet sám založí.
2. V části **Účet** klikněte na **Nová instance** a pojmenujte ji (třeba podle domény serveru). Instance je jeden váš server remio.
3. Zkopírujte zobrazený klíč. Začíná na `rr_` a uvidíte ho jen jednou.
4. Vložte ho do souboru `.env` vašeho serveru jako `PUSH_RELAY_TOKEN=rr_…` a server restartujte.

Server si potom zařízení uživatelů zaregistruje sám, nic dalšího nastavovat nemusíte. Stav relay, tarif a limity uvidíte v administraci serveru na stránce **Přehled** v kartě **Upozornění**.

Když klíč ztratíte nebo unikne, smažte instanci v relay a vytvořte novou.

## Tarify

Limity platí pro každý server (instanci) zvlášť. Jeden účet může mít až 10 serverů.

| | Zdarma | Podporovatel |
| --- | --- | --- |
| Zařízení na jeden server | 15 | 500 |
| Upozornění denně na jeden server | 1 000 | 20 000 |
| Cena | zdarma | roční předplatné, částku si zvolíte sami |

Pro domácnost nebo malý tým tarif zdarma obvykle stačí. Když dojde denní limit, upozornění se do půlnoci (UTC) neposílají. Připomínky zvoní dál a aplikace se synchronizují jako bez relay. Vyčerpaný limit hlásí administrace serveru v kartě Upozornění.

### Jak se stát podporovatelem

1. Na stránce účtu v relay klikněte na **Stát se podporovatelem**. Předplatné se platí přes Gumroad a částku za rok si zvolíte sami.
2. Gumroad vám e-mailem pošle licenční klíč.
3. V relay v části **Účet** vložte klíč do pole **Licenční klíč** a klikněte na **Ověřit**.

Tarif se změní hned a platí pro všechny servery na vašem účtu. Na serverech nic měnit nemusíte.

Předplatné se obnovuje jednou za rok a 14 dní předem vám přijde e-mail. Když předplatné zrušíte, tarif Podporovatel platí do konce zaplaceného roku a potom se účet vrátí na zdarma. Do 14 dní od každé platby vám na požádání vrátíme celou částku.

## Neaktivní účty

Účet, přes který 12 měsíců neprošlo žádné upozornění, se smaže. Měsíc předem vám přijde e-mail. U podporovatelů se lhůta počítá až od konce předplatného. Účet můžete kdykoli smazat sami v jeho nastavení.

## Kontakt

Dotazy k relay posílejte na [remio@bitori.cz](mailto:remio@bitori.cz). Podmínky a zásady ochrany soukromí relay najdete na [push.remio.bitori.cz](https://push.remio.bitori.cz).
