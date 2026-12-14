---
title: Vlastnosti, šablony a historie
description: Vlastnosti a štítky poznámek, panel Informace, šablony a obnovení starší verze.
sidebar:
  order: 4
---

## Vlastnosti

Vlastnosti jsou pole s údaji o poznámce, třeba stav, termín, odpovědný člověk nebo štítky. Zobrazují se pod názvem poznámky:

- **Web:** panel **Vlastnosti** pod názvem, dá se sbalit.
- **Android:** sekce **Vlastnosti** pod názvem.
- **iPhone, iPad a Mac:** štítky jsou přímo pod názvem, ostatní vlastnosti v panelu **Informace**.

Vlastnost do poznámky přidáte tlačítkem **Přidat vlastnost**: vyberete existující, nebo založíte novou (název a typ). Hodnotu vymažete křížkem, celou vlastnost z poznámky odstraníte volbou **Odebrat z poznámky**.

### Typy vlastností

| Typ | K čemu |
| --- | --- |
| Text | libovolný text |
| Číslo | číselná hodnota |
| Datum | datum |
| Zaškrtnutí | ano, nebo ne |
| Výběr | jedna hodnota z nabídky |
| Štítky | více hodnot z nabídky, mohou být barevné |
| Odkaz | webová adresa |
| Uživatel (na Androidu Osoba) | člověk, se kterým kolekci sdílíte |
| Poznámka | odkaz na jinou poznámku |

### Správa vlastností

Vlastnosti spravujete na jednom místě:

- **Web:** **Nastavení** → **Poznámky** → **Vlastnosti poznámek**.
- **Android:** v modulu Poznámky karta **Vlastnosti**.

Na webu tam určíte, jestli vlastnost platí **ve všech mých kolekcích**, nebo jen ve **vybraných kolekcích**, nastavíte hodnoty pro výběr a štítky (i s barvou) a **výchozí hodnotu** pro nové poznámky (například dnešní datum nebo autora poznámky). Na iPhonu, iPadu a Macu se hodnoty výběru nastavit nedají, použijte web nebo Android.

Dobré vědět:

- Přejmenovaná hodnota výběru se přepíše ve všech poznámkách.
- Typ jde změnit jen na slučitelný a hodnoty se převedou.
- Smazání vlastnosti smaže její hodnoty ve všech poznámkách. remio se proto zeptá.
- Upravit nebo smazat vlastnost může jen ten, kdo ji založil. Kolekce může mít nejvýš 50 vlastností.

## Informace o poznámce

Kromě vašich vlastností zobrazuje remio i údaje, které nejde měnit: kdy byla poznámka **vytvořena** a **změněna**, kdo ji **vytvořil**, kde leží (**Umístění**), počet **slov** a **zpětné odkazy**. Na webu jsou v panelu **Vlastnosti**, na iPhonu, iPadu a Macu v panelu **Informace**, na Androidu v řádku pod názvem.

## Šablony

Ze kterékoli poznámky uděláte šablonu volbou **Použít jako šablonu** v její nabídce (na webu pod **Více**).

Novou poznámku ze šablony pak vytvoříte v nabídce kolekce nebo složky (**Nová z šablony**). Kopie převezme text, vlastnosti i přiložené soubory. Pokud šablona obsahuje `{{datum}}` nebo `{{název}}`, doplní se dnešní datum a název nové poznámky.

## Historie verzí

remio průběžně ukládá starší podoby poznámky. Otevřete je volbou **Historie** (na Macu **Zobrazit historii**, ⌥⌘Y).

- Verze vznikají automaticky při psaní, nejvýš jednou za 10 minut. Tlačítkem **Uložit verzi** uložíte verzi i ručně (nejvýš 50 ručních verzí).
- Uchovávají se všechny verze z posledních 24 hodin, pak jedna denně po 30 dní a jedna týdně po dobu jednoho roku.
- **Obnovit tuto verzi** vrátí poznámku do staré podoby pro všechny. Současný text se předtím uloží jako další verze, takže nic neztratíte.

Historii vidí jen vlastník kolekce a ti, kdo ji upravují. Kdo poznámku jen čte, historii neotevře.
