---
title: Requirements
description: What you need before installing the remio server.
sidebar:
  order: 1
---

## Server

- **Linux with Docker and Docker Compose** (the `docker compose` plugin, not the old `docker-compose`). Prebuilt images are available for **amd64** (most servers and VPSs) and **arm64** (such as Raspberry Pi 4 and 5).
- **Git** to download the files from the repository.

remio runs in three containers: the server (API, sync, web app), a PostgreSQL database and, optionally, Caddy for HTTPS.

## Memory and disk

Estimates for a household or a small team:

| | Minimum | Recommended |
| --- | --- | --- |
| Memory (RAM) | 1 GB | 2 GB or more |
| Free disk space | 2 GB | 10 GB or more |

Over time, most of the space goes to **attachments** (up to 25 MB each) and **backups**. If you build the server from source instead of pulling the prebuilt image, expect to need more memory during the build.

## Domain and network

- **A domain** (or subdomain) such as `remio.example.com` with a DNS record pointing to your server.
- **Ports 80 and 443** reachable from the internet if the built-in Caddy handles HTTPS. Caddy uses port 80 to verify the domain with Let's Encrypt.
- If you already run a reverse proxy (Nginx Proxy Manager, Traefik, Nginx), the ports stay with it. See [HTTPS](../https/).

:::caution
remio works only over HTTPS. The apps will not connect to a server without a valid certificate.
:::

## Optional

- **An SMTP server** for invitations and password resets by email. See [Email (SMTP)](../../config/smtp/).
- **An identity provider** (OIDC) such as PocketID, if you want to sign in through it. See [OIDC](../../config/oidc/).
