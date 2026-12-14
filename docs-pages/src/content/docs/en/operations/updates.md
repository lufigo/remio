---
title: Updates
description: Move your server to a new remio version, or pin a specific one.
sidebar:
  order: 3
---

New remio versions are published as Docker images. What changed in each version is listed in [GitHub Releases](https://github.com/lufigo/remio/releases).

## Steps

1. **Back up.** Run `./ops/backup.sh` before every update (see [Backups and restore](../backups/)).
2. Read the release notes, especially if you are skipping several versions.
3. In the directory with `docker-compose.yml`, pull the new version and restart the server:

```bash
docker compose pull
docker compose up -d
```

4. Check that the server is running:

```bash
docker compose logs -f server
```

The **Overview** page in the administration shows the **Server version**.

## The database upgrades itself

If a new version changes the database structure, the server handles it on start. There is nothing else to run. The upgrade only goes forward: an older server version may not work with an upgraded database.

If you need to go back to an older version after an update, pin it (see below) and restore the backup you made before updating.

## Pinning a version

By default you always get the newest version (`latest`). If you would rather update deliberately, set a specific version in `.env`:

```bash
REMIO_TAG=1.2.3
```

Take the number from GitHub Releases, without the leading `v` (release `v1.2.3` is `REMIO_TAG=1.2.3`). To move to a new version later, change the number in `.env` and run `docker compose pull` and `docker compose up -d` again.

You can also pin just a series, for example `REMIO_TAG=1.2`. You then get fixes within 1.2, but no bigger changes.

## Apps

The apps on your phone, tablet and computer update separately, depending on where you installed them from. See [Android](../../apps/android/), [iPhone and iPad](../../apps/iphone-ipad/) and [Mac](../../apps/mac/). The web app updates with the server; just reload the page.
