---
title: Install with Docker Compose
description: Download, configure .env, start the server and find where data lives.
sidebar:
  order: 2
---

## 1. Get the files

```bash
git clone https://github.com/lufigo/remio.git
cd remio
```

The folder contains `docker-compose.yml`, the configuration template `.env.example`, the Caddy configuration in `ops/Caddyfile` and backup scripts.

## 2. Create `.env`

```bash
cp .env.example .env
```

Open `.env` in an editor and fill in the required values:

| Variable | What goes in |
| --- | --- |
| `POSTGRES_PASSWORD` | a strong database password |
| `PUBLIC_URL` | the public server address, always `https://`, such as `https://remio.example.com` |
| `TOKEN_SIGNING_KEY` | a random key of at least 32 characters |

Generate random values like this:

```bash
openssl rand -base64 32
```

Use a different value for `TOKEN_SIGNING_KEY` and for `POSTGRES_PASSWORD`. Pick the database password before the first start: the database stores it then, and changing it in `.env` later is not enough.

:::caution
The server refuses to start while any `change-me` placeholder is left in `.env`. The `OIDC_*` lines in the template are commented out, so the server uses local accounts only. To sign in through an identity provider, uncomment them and fill them in as described in [OIDC](../../config/oidc/).
:::

All other variables are optional, see [Environment variables](../../config/env/). For HTTPS through the built-in Caddy, also set `SITE_ADDRESS` and `TRUST_PROXY`, see [HTTPS](../https/).

## 3. Start the server

With the built-in Caddy (remio takes care of HTTPS):

```bash
docker compose pull
docker compose --profile tls up -d
```

With your own reverse proxy:

```bash
docker compose pull
docker compose up -d
```

On first start the server sets up the database by itself.

:::tip
Instead of the prebuilt image you can build the server from source: `docker compose up -d --build`. It takes longer and needs more memory.
:::

## 4. Check that it runs

```bash
curl localhost:3000/health
```

The answer `{"status":"ok"}` means the server is running and can reach the database. If it does not start, check the log:

```bash
docker compose logs -f server
```

An `Invalid configuration` error names the value in `.env` that is wrong.

## Where the data lives

Data is kept in named Docker volumes:

| Volume | Contents |
| --- | --- |
| `pgdata` | the database: accounts, tasks, notes |
| `data` | attachments and files in notes |
| `caddy_data`, `caddy_config` | Caddy certificates and settings |

The `secrets` folder next to `docker-compose.yml` holds key files (for push, for example). The server sees it read-only.

Volumes survive restarts and updates. `docker compose down -v`, however, deletes them along with all data. To back up the database and attachments, use the `./ops/backup.sh` script, see [Backups](../../operations/backups/).

## Updating

```bash
git pull
docker compose pull
docker compose --profile tls up -d
```

Make a backup before a bigger update. Database changes run automatically on start. More in [Updates](../../operations/updates/).
