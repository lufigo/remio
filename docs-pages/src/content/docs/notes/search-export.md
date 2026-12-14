---
title: Hledání, export a import
description: Hledání v poznámkách i úkolech najednou a přenos poznámek v Markdownu.
sidebar:
  order: 5
---

## Hledání

Jedno hledání prochází úkoly i poznámky, včetně poznámek, které s vámi někdo sdílí.

- **Web:** stiskněte ⌘K (Ctrl+K), nebo klikněte do pole hledání v postranním panelu. Rozsah přepnete klávesou Tab: **Všude**, nebo **V této kolekci** (u úkolů **V tomto seznamu**).
- **Android:** pole **Hledat** prohledá úkoly, poznámky i značky.
- **iPhone, iPad a Mac:** hledání najde úkoly, poznámky, seznamy i složky. Na Macu ho otevřete také zkratkou ⌘K.

Hledá se podle začátků slov a bez ohledu na diakritiku, takže „pozn“ najde i „Poznámky“.

Na iPhonu, iPadu a Macu se názvy poznámek hledají i offline. Celý text poznámek jde hledat jen se spojením se serverem.

## Export do Markdownu

Poznámky si můžete kdykoli stáhnout jako soubory Markdown, které otevře třeba Obsidian nebo jakýkoli textový editor.

- **Poznámka:** v nabídce poznámky **Exportovat do Markdownu**. Vznikne soubor `.md`, nebo ZIP, pokud poznámka obsahuje soubory.
- **Složka nebo kolekce:** stejná volba v jejich nabídce (na webu pod **Více**). Vznikne ZIP se stejnými složkami jako v remiu a přílohami ve vlastní podsložce.

Vlastnosti poznámky se uloží do hlavičky souboru (YAML), odkazy mezi poznámkami jako `[[název]]`.

## Import

Do kolekce nebo složky můžete nahrát soubor `.md` nebo ZIP se soubory `.md`, například celý trezor z Obsidianu.

1. V nabídce kolekce nebo složky zvolte **Importovat Markdown nebo ZIP** (na iPhonu, iPadu a Macu **Importovat Markdown…**).
2. Vyberte soubor.

remio zachová složky, odkazy mezi poznámkami, obrázky a přílohy. Vlastnosti z hlavičky spáruje podle názvu, chybějící založí. Importovat může jen ten, kdo kolekci upravuje.

Limity jednoho importu: nejvýš 2000 poznámek, 200 MB po rozbalení a 2 MB na jednu poznámku. Skryté složky (začínající tečkou) se přeskočí.

Export i import potřebují spojení se serverem.

## Záloha všech dat

Export do Markdownu je určený pro přenos poznámek. Kompletní export vašich dat najdete v **Nastavení** (**Exportovat moje data**), viz [Koš a export](../../operations/trash-export/). O zálohu celého serveru se stará správce ([Zálohy](../../operations/backups/)).
