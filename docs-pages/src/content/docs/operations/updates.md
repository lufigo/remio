---
title: Aktualizace
description: Jak převést server na novou verzi remia a jak připnout konkrétní verzi.
sidebar:
  order: 3
---

Nové verze remia vycházejí jako Docker image. Co se ve verzi změnilo, najdete v [GitHub Releases](https://github.com/lufigo/remio/releases).

## Postup

1. **Zálohujte.** Před každou aktualizací spusťte `./ops/backup.sh` (viz [Zálohy a obnova](../backups/)).
2. Přečtěte si poznámky k vydání, hlavně pokud přeskakujete víc verzí.
3. V adresáři s `docker-compose.yml` stáhněte novou verzi a restartujte server:

```bash
docker compose pull
docker compose up -d
```

4. Zkontrolujte, že server běží:

```bash
docker compose logs -f server
```

Verzi serveru uvidíte v administraci na stránce **Přehled** (**Verze serveru**).

## Databáze se převede sama

Pokud nová verze mění strukturu databáze, server to udělá sám při startu. Nic dalšího spouštět nemusíte. Převod je jednosměrný: starší verze serveru s převedenou databází nemusí fungovat.

Když se po aktualizaci potřebujete vrátit na starší verzi, připněte ji (níže) a obnovte zálohu z doby před aktualizací.

## Připnutí verze

Ve výchozím stavu se stahuje vždy nejnovější verze (`latest`). Pokud chcete aktualizovat jen ručně a vědomě, nastavte konkrétní verzi v souboru `.env`:

```bash
REMIO_TAG=1.2.3
```

Číslo verze vezměte z GitHub Releases, bez úvodního písmene `v` (vydání `v1.2.3` je `REMIO_TAG=1.2.3`). Na novou verzi pak přejdete tak, že číslo v `.env` změníte a znovu spustíte `docker compose pull` a `docker compose up -d`.

Místo celého čísla můžete připnout i jen řadu, například `REMIO_TAG=1.2`. Pak dostáváte opravy v rámci verze 1.2, ale ne větší změny.

## Aplikace

Aplikace v telefonu, tabletu a počítači se aktualizují zvlášť, podle toho, odkud jste je nainstalovali. Viz [Android](../../apps/android/), [iPhone a iPad](../../apps/iphone-ipad/) a [Mac](../../apps/mac/). Webová aplikace se aktualizuje se serverem, stačí obnovit stránku.
