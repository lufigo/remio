---
title: Backups and restore
description: Back up the database and attachments, schedule backups and restore your server.
sidebar:
  order: 2
---

remio ships two scripts in the `ops/` folder. Run them on the server, in the directory that contains `docker-compose.yml`.

## What gets backed up

`./ops/backup.sh` writes two files:

- `db-<time>.dump`: the whole database (accounts, lists, tasks, notes, settings),
- `data-<time>.tar`: attachments and other server files.

The database is saved first, then the files. That way the file backup always contains everything the database refers to.

:::caution
The backup does **not** include your `.env` file or the `secrets` folder (push keys and the calendar key `calendar.key`). Keep them somewhere else, for example in a password manager. Without the calendar key, a restored server cannot read subscription addresses or CalDAV passwords.
:::

## Manual backup

```bash
./ops/backup.sh                  # saves to the backups/ folder
./ops/backup.sh /mnt/backups     # saves to another folder
```

After a backup, **Last backup** on the **Overview** page of the administration updates.

## Scheduled backups with cron

On the server, run `crontab -e` and add a line. This example backs up every day at 2:30 and deletes backups older than 14 days:

```bash
30 2 * * * cd /path/to/remio && ./ops/backup.sh /mnt/backups && find /mnt/backups -name 'db-*' -mtime +14 -delete && find /mnt/backups -name 'data-*' -mtime +14 -delete
```

Replace `/path/to/remio` with the directory that contains `docker-compose.yml`.

A few rules of thumb:

- Copy backups **off the server** (another disk, another machine, cloud storage). A backup on the same disk will not help when that disk fails.
- Backups contain every user's personal data. Protect them as well as the server itself.
- Check **Last backup** in the administration now and then.

## Restore

:::danger
Restoring **deletes all current data** on the server and replaces it with the backup. That is why the script requires `--yes`.
:::

```bash
./ops/restore.sh backups/db-<time>.dump backups/data-<time>.tar --yes
```

The script stops the server, recreates the database, loads the backup, restores the files and starts the server again. If the server is newer than the backup, it upgrades the database on start.

The apps resync with the server on their own afterwards. Anything that changed on the server after the backup was made is lost.

## Test your restore

A backup you have never restored is only a hope. Every now and then, do a dry run:

1. Install remio on another machine following the [installation guide](../../install/docker-compose/).
2. Copy your latest backup there and run `./ops/restore.sh`.
3. Open the web app, sign in and check that your lists, tasks, notes and attachments are all there.
