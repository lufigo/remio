---
title: Požadavky
description: Co potřebujete, než server remio nainstalujete.
sidebar:
  order: 1
---

## Server

- **Linux s Dockerem a Docker Compose** (plugin `docker compose`, ne starý `docker-compose`). Hotové obrazy jsou pro procesory **amd64** (běžné servery a VPS) i **arm64** (například Raspberry Pi 4 a 5).
- **Git** na stažení souborů z repozitáře.

remio běží ve třech kontejnerech: server (API, synchronizace, web), databáze PostgreSQL a volitelně Caddy pro HTTPS.

## Výkon a místo na disku

Odhady pro domácnost nebo malý tým:

| | Minimum | Doporučeno |
| --- | --- | --- |
| Paměť (RAM) | 1 GB | 2 GB a více |
| Volné místo na disku | 2 GB | 10 GB a více |

Nejvíc místa časem zaberou **přílohy** (jedna může mít až 25 MB) a **zálohy**. Pokud budete server stavět ze zdrojového kódu místo stažení hotového obrazu, počítejte během sestavení s víc pamětí.

## Doména a síť

- **Doména** (nebo subdoména), například `remio.example.com`, jejíž DNS záznam ukazuje na váš server.
- **Porty 80 a 443** dostupné z internetu, pokud HTTPS zajišťuje vestavěný Caddy. Na portu 80 si Caddy ověřuje doménu u Let's Encrypt.
- Pokud už máte vlastní reverzní proxy (Nginx Proxy Manager, Traefik, Nginx), porty zůstávají na ní. Viz [HTTPS](../https/).

:::caution
remio funguje jen přes HTTPS. Aplikace se k serveru bez platného certifikátu nepřipojí.
:::

## Volitelně

- **SMTP server** pro pozvánky a zapomenutá hesla e-mailem. Viz [SMTP](../../config/smtp/).
- **Poskytovatel identity** (OIDC), například PocketID, pokud se chcete přihlašovat přes něj. Viz [OIDC](../../config/oidc/).
