---
title: iPhone a iPad
description: Aplikace remio pro iPhone a iPad, oznámení a naléhavé připomínky.
sidebar:
  order: 3
---

## Požadavky a instalace

remio potřebuje iOS nebo iPadOS 18 či novější. Aplikaci v App Storu připravujeme. Jedna aplikace bude fungovat na iPhonu i iPadu.

Po instalaci aplikaci otevřete a připojte se ke svému serveru, viz [Připojení aplikace](../connect/).

## Oznámení

Připomínky plánuje přímo iPhone nebo iPad, takže přijdou i bez internetu. Aby se ukázaly, musíte remiu povolit oznámení. Aplikace se zeptá sama, když je poprvé potřebuje.

Pokud jste oznámení omylem zakázali, povolíte je v **Nastavení → Oznámení → remio**. Tam také nechte zapnutá **Časově citlivá oznámení**. Naléhavé připomínky pak projdou i zapnutým režimem soustředění.

## Naléhavé připomínky

Úkol označený jako naléhavý se připomíná důrazněji. Jak přesně, záleží na verzi systému:

- **iOS 26.1 a novější**: naléhavá připomínka zvoní jako budík i v tichém režimu, dokud ji nepotvrdíte. Při prvním naléhavém úkolu se aplikace zeptá, jestli smí nastavovat budíky. Povolte to.
- **Starší verze iOS**: naléhavá připomínka přijde jako časově citlivé oznámení a opakuje se pětkrát po 2 minutách, dokud úkol nesplníte nebo neodložíte. Tichý režim ale neprorazí.

Na oznámení připomínky najdete tlačítka **Hotovo** a **Odložit o 10 min**.

## Limit 64 připomínek

iOS dovolí každé aplikaci mít naplánovaných nejvýš 64 oznámení dopředu. remio proto plánuje jen ty nejbližší a další doplňuje průběžně, když aplikaci otevřete nebo když se synchronizuje na pozadí. Naléhavá připomínka na starším iOS zabere víc míst, protože se opakuje.

Pro většinu lidí to nic nemění. Pokud máte na příští dny opravdu hodně připomínek, otevřete občas aplikaci, aby si plán obnovila.

## Okamžitá synchronizace

Když je aplikace otevřená, změny z jiných zařízení přicházejí hned. Na pozadí ji probudí push ze serveru. Pokud ho server nemá nastavený, aplikace se o změnách dozví při příštím otevření. Připomínky na tom nezávisí. Nastavení pushe pro správce je v [Upozornění přes push relay](../../config/push-relay/).

## iPad

Na iPadu se remio zobrazí ve třech sloupcích (seznamy, úkoly, detail). S hardwarovou klávesnicí můžete používat klávesové zkratky, viz [Klávesové zkratky](../../more/shortcuts/). Úkoly jde přesouvat tažením a přílohy přidávat přetažením souboru.
