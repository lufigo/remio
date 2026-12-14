---
title: Chytré zadání
description: Napište úkol jednou větou a remio z ní vytáhne datum, čas, opakování, značky a prioritu.
sidebar:
  order: 3
---

Když píšete nový úkol, nemusíte datum a čas nastavovat v detailu. Napište je rovnou do řádku, česky nebo anglicky. remio je z textu vyjme a v názvu úkolu zůstane jen to, čemu nerozumí.

Chytré zadání funguje v poli pro nový úkol na webu, v Androidu, na iPhonu a iPadu i v rychlém zadání na Macu. Aplikace pro iPhone a iPad pod polem ukáže náhled toho, co rozpoznala.

## Příklady

Data v tabulce jsou počítaná, jako by dnes byl čtvrtek 26. listopadu.

| Napíšete | Název úkolu | Co se nastaví |
|---|---|---|
| `Dobít O2 zítra v 12 každý rok #live` | Dobít O2 | zítra (27. 11.) ve 12:00, každý rok, značka live |
| `Call dentist tomorrow at 5pm every 2 weeks` | Call dentist | zítra v 17:00, každé 2 týdny |
| `Koupit mléko !!` | Koupit mléko | střední priorita |
| `schůzka v sobotu` | schůzka | sobota 28. 11. |
| `meeting on friday` | meeting | pátek 27. 11. |
| `faktura 5. 12.` | faktura | 5. 12. letošního roku |
| `daně 1.3.` | daně | 1. 3. příštího roku (letošní už prošel) |
| `úkol za 2 týdny` | úkol | 10. 12. |
| `report in 3 days` | report | 29. 11. |
| `zavolat 9:30` | zavolat | dnes v 9:30 |
| `nájem každý měsíc` | nájem | dnes, pak každý měsíc 26. |
| `zalít kytky denně` | zalít kytky | dnes, pak každý den |
| `kód v 99` | kód v 99 | nic, 99 není platný čas |

## Co remio rozpozná

**Den**
- `dnes`, `dneska`, `zítra`, `pozítří` – anglicky `today`, `tomorrow`, `day after tomorrow`.
- Dny v týdnu: `pondělí` až `neděle`, také s předložkou (`v pondělí`, `ve středu`). Anglicky `monday` až `sunday`, zkratky `mon` až `sun`, s `on` nebo `next`. Vždy jde o nejbližší takový den **po** dnešku, takže „pátek“ napsaný v pátek znamená příští týden.
- Za kolik dní: `za 3 dny`, `za 2 týdny`, anglicky `in 3 days`, `in 2 weeks`.
- Konkrétní datum: `5. 12.`, `5.12.`, `5. 12. 2027` nebo `2027-01-15`. Datum bez roku, které letos už prošlo, se posune na příští rok. Neexistující datum, třeba `31. 2.`, zůstane v názvu.

**Čas**
- `v 12`, `ve 12:30`, `@ 9`, samotné `9:30`, anglicky `at 5pm`, `at 12am`.
- Když napíšete jen čas bez dne, úkol dostane dnešní datum.

**Opakování**
- `denně`, `týdně`, `měsíčně`, `ročně` – anglicky `daily`, `weekly`, `monthly`, `yearly`.
- `každý den`, `každý týden`, `každý měsíc`, `každý rok`, s číslem `každé 2 týdny`, `každé 3 měsíce`. Anglicky `every week`, `every 3 months`.
- Měsíční opakování připadne vždy na stejný den v měsíci jako první datum.
- Opakování bez data začne dnes.

**Značky**
- `#název` přidá značku. Název může obsahovat písmena, číslice, `-` a `_`. Značek můžete napsat víc, `#Práce` a `#práce` se berou jako jedna.

**Priorita**
- `!` nízká, `!!` střední, `!!!` vysoká. Vykřičníky musí stát samostatně, oddělené mezerou.

## Dobré vědět

- Většinu slov remio pozná i bez diakritiky, třeba `zitra`, `patek` nebo `tydne`. U slova `každý` a u tvarů `týdny` a `měsíce` ale diakritiku napište.
- Velikost písmen nehraje roli.
- Když napíšete jen `zítra` a nic dalšího, úkol dostane název „zítra“, protože bez názvu vzniknout nemůže.
- Seznam se v chytrém zadání nevybírá. Úkol se uloží do seznamu, který máte otevřený, nebo do toho, který vyberete u pole.
- Co remio nepozná, zůstane v názvu. Datum nebo čas pak upravíte v [detailu úkolu](../tasks/).
