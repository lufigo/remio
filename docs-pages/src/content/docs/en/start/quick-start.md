---
title: Quick start
description: The shortest path from an empty server to your first sync.
sidebar:
  order: 3
---

This page sums up the whole setup in five steps. The linked pages have the details.

## 1. Prepare a server

You need a Linux server with Docker, a domain (such as `remio.example.com`) pointing to it, and ports 80 and 443 open. See [Requirements](../../install/requirements/).

## 2. Start remio

```bash
git clone https://github.com/lufigo/remio.git
cd remio
cp .env.example .env
```

In `.env`, fill in at least:

- `POSTGRES_PASSWORD` – a strong database password,
- `PUBLIC_URL` – the server address, such as `https://remio.example.com`,
- `TOKEN_SIGNING_KEY` – generate it with `openssl rand -base64 32`,
- `SITE_ADDRESS=remio.example.com` and `TRUST_PROXY=true` for HTTPS through the built-in Caddy.

Leave the `OIDC_*` lines commented out; you can turn on sign-in through an identity provider later. Then start the server:

```bash
docker compose pull
docker compose --profile tls up -d
```

Details in [Install with Docker Compose](../../install/docker-compose/) and [HTTPS](../../install/https/).

## 3. Open the web app and create an account

Open the server address in your browser and create an account. **The first account on the server becomes the administrator**, so do this right away. See [First sign-in](../../install/first-login/).

## 4. Install an app

Install remio on your phone, tablet or Mac: [Android](../../apps/android/), [iPhone and iPad](../../apps/iphone-ipad/), [Mac](../../apps/mac/). The web app needs no installation, see [Web](../../apps/web/).

## 5. Connect the app

On the sign-in screen, enter the server address (`https://remio.example.com`), then your email and password. The app downloads your data and keeps itself in sync from then on.

## What's next

- Invite other people: [Accounts and sign-up](../../config/accounts/).
- Turn on push so the apps sync in the background too: [Push notifications](../../config/push/).
- Set up email for invitations and password resets: [Email (SMTP)](../../config/smtp/).
