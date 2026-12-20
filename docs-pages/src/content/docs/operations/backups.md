---
title: Zálohy a obnova
description: Jak zálohovat databázi a přílohy, plánovat zálohy a obnovit server.
sidebar:
  order: 2
---

remio má dva skripty ve složce `ops/`. Spouštějí se na serveru v adresáři, kde je `docker-compose.yml`.

## Co se zálohuje

Skript `./ops/backup.sh` uloží dva soubory:

- `db-<čas>.dump`: celou databázi (účty, seznamy, úkoly, poznámky, nastavení),
- `data-<čas>.tar`: přílohy a další soubory serveru.

Databáze se ukládá jako první, potom soubory. Záloha souborů tak vždy obsahuje všechno, na co databáze odkazuje.

:::caution
Záloha **neobsahuje** soubor `.env` ani složku `secrets` (klíče pro push a klíč kalendáře `calendar.key`). Uložte si je zvlášť, například do správce hesel. Bez klíče kalendáře server po obnově nepřečte adresy odběrů ani hesla k účtům CalDAV.
:::

## Ruční záloha

```bash
./ops/backup.sh                  # uloží do složky backups/
./ops/backup.sh /mnt/zalohy      # uloží do jiné složky
```

Po záloze se v administraci na stránce **Přehled** změní **Poslední záloha**.

## Pravidelná záloha přes cron

Na serveru otevřete `crontab -e` a přidejte řádek. Tento příklad zálohuje každý den ve 2:30 a zálohy starší než 14 dní smaže:

```bash
30 2 * * * cd /cesta/k/remio && ./ops/backup.sh /mnt/zalohy && find /mnt/zalohy -name 'db-*' -mtime +14 -delete && find /mnt/zalohy -name 'data-*' -mtime +14 -delete
```

Cestu `/cesta/k/remio` nahraďte adresářem s `docker-compose.yml`.

Pár zásad:

- Kopírujte zálohy **mimo server** (jiný disk, jiný počítač, úložiště v cloudu). Záloha na stejném disku vám při jeho poruše nepomůže.
- Zálohy obsahují osobní data všech uživatelů. Chraňte je stejně jako server.
- Občas zkontrolujte **Poslední záloha** v administraci.

## Obnova

:::danger
Obnova **smaže všechna současná data** na serveru a nahradí je zálohou. Proto skript vyžaduje `--yes`.
:::

```bash
./ops/restore.sh backups/db-<čas>.dump backups/data-<čas>.tar --yes
```

Skript zastaví server, vytvoří databázi znovu, nahraje do ní zálohu, obnoví soubory a server zase spustí. Pokud je server novější než záloha, při startu si databázi sám převede na novou verzi.

Aplikace se po obnově samy znovu synchronizují se serverem. Co se na serveru změnilo po vytvoření zálohy, se ztratí.

## Vyzkoušejte si obnovu

Záloha, kterou jste nikdy neobnovili, je jen naděje. Jednou za čas si obnovu zkuste nanečisto:

1. Na jiném počítači nainstalujte remio podle [instalace](../../install/docker-compose/).
2. Zkopírujte tam poslední zálohu a spusťte `./ops/restore.sh`.
3. Otevřete web, přihlaste se a zkontrolujte, že jsou na místě seznamy, úkoly, poznámky a přílohy.
