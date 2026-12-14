---
title: Instalace přes Docker Compose
description: Stažení, konfigurace v .env, první spuštění a kde leží data.
sidebar:
  order: 2
---

## 1. Stáhněte soubory

```bash
git clone https://github.com/lufigo/remio.git
cd remio
```

Ve složce je `docker-compose.yml`, vzor konfigurace `.env.example`, nastavení Caddy v `ops/Caddyfile` a skripty pro zálohy.

## 2. Připravte `.env`

```bash
cp .env.example .env
```

Otevřete `.env` v editoru a vyplňte povinné hodnoty:

| Proměnná | Co do ní patří |
| --- | --- |
| `POSTGRES_PASSWORD` | silné heslo k databázi |
| `PUBLIC_URL` | veřejná adresa serveru, vždy `https://`, například `https://remio.example.com` |
| `TOKEN_SIGNING_KEY` | náhodný klíč, aspoň 32 znaků |

Náhodné hodnoty vygenerujete takto:

```bash
openssl rand -base64 32
```

Použijte zvláštní hodnotu pro `TOKEN_SIGNING_KEY` a zvláštní pro `POSTGRES_PASSWORD`. Heslo k databázi zvolte hned napoprvé: databáze si ho uloží při prvním spuštění a pozdější změna v `.env` nestačí.

:::caution
Server odmítne nastartovat, dokud v `.env` zůstane některá zástupná hodnota `change-me`. Řádky `OIDC_*` jsou ve vzoru zakomentované, server bez nich používá jen místní účty. Přihlášení přes poskytovatele identity zapnete tak, že je odkomentujete a vyplníte podle stránky [OIDC](../../config/oidc/).
:::

Ostatní proměnné jsou volitelné, přehled je v [Proměnné prostředí](../../config/env/). Pro HTTPS přes vestavěný Caddy doplňte ještě `SITE_ADDRESS` a `TRUST_PROXY`, viz [HTTPS](../https/).

## 3. Spusťte server

S vestavěným Caddy (HTTPS zařídí remio samo):

```bash
docker compose pull
docker compose --profile tls up -d
```

S vlastní reverzní proxy stačí:

```bash
docker compose pull
docker compose up -d
```

Při prvním startu si server sám připraví databázi.

:::tip
Místo hotového obrazu můžete server sestavit ze zdrojového kódu: `docker compose up -d --build`. Trvá to déle a potřebuje víc paměti.
:::

## 4. Ověřte, že běží

```bash
curl localhost:3000/health
```

Odpověď `{"status":"ok"}` znamená, že server běží a vidí databázi. Když server nenastartuje, podívejte se do logu:

```bash
docker compose logs -f server
```

Chyba `Invalid configuration` říká, která hodnota v `.env` je špatně.

## Kde jsou data

Data leží v pojmenovaných svazcích (volumes) Dockeru:

| Svazek | Obsah |
| --- | --- |
| `pgdata` | databáze: účty, úkoly, poznámky |
| `data` | přílohy a soubory z poznámek |
| `caddy_data`, `caddy_config` | certifikáty a nastavení Caddy |

Složka `secrets` vedle `docker-compose.yml` slouží pro soubory s klíči (například pro push). Server ji vidí jen pro čtení.

Svazky přežijí restart i aktualizaci. Příkaz `docker compose down -v` je ale smaže, včetně všech dat. Na zálohu databáze a příloh slouží skript `./ops/backup.sh`, viz [Zálohy](../../operations/backups/).

## Aktualizace

```bash
git pull
docker compose pull
docker compose --profile tls up -d
```

Před větší aktualizací udělejte zálohu. Změny databáze proběhnou automaticky při startu. Více v [Aktualizace](../../operations/updates/).
