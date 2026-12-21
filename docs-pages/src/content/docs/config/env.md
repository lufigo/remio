---
title: Proměnné prostředí
description: Přehled všech nastavení serveru v souboru .env.
sidebar:
  order: 6
---

Server se nastavuje v souboru `.env` vedle `docker-compose.yml`. Vzor je v `.env.example`. Po každé změně server restartujte:

```bash
docker compose up -d --force-recreate server
```

Když je některá hodnota špatně, server nenastartuje a v logu (`docker compose logs server`) vypíše `Invalid configuration` s názvem proměnné. Zástupné hodnoty `change-me` ze vzoru server odmítne.

## Základ

| Proměnná | Povinná | Výchozí | Význam |
| --- | --- | --- | --- |
| `POSTGRES_PASSWORD` | ano | – | heslo k databázi; zvolte ho před prvním spuštěním |
| `PUBLIC_URL` | ano | – | veřejná adresa serveru, například `https://remio.example.com`; používá se v odkazech v e-mailech a pro přihlášení přes OIDC |
| `TOKEN_SIGNING_KEY` | ano | – | tajný klíč pro podepisování přihlášení, aspoň 32 znaků (`openssl rand -base64 32`) |
| `REMIO_TAG` | ne | `latest` | verze obrazu serveru, například `1.0.1` |

## Síť a HTTPS

| Proměnná | Povinná | Výchozí | Význam |
| --- | --- | --- | --- |
| `SITE_ADDRESS` | s Caddy | `localhost` | doména pro vestavěný Caddy (profil `tls`), například `remio.example.com` |
| `TRUST_PROXY` | za proxy | `false` | adresa nebo podsíť reverzní proxy (Nginx Proxy Manager…), jak ji vidí server; víc jich oddělte čárkou. Číslo (počet proxy) nefunguje. `true` věří všem a klient, který se dostane na server mimo proxy, si může vymyslet adresu |
| `REMIO_BIND` | ne | `127.0.0.1:3000` | adresa a port, na kterých server naslouchá; pro proxy na jiném stroji třeba `192.168.1.10:8092` |

Podrobnosti v [HTTPS](../../install/https/).

## Přihlášení přes OIDC

Vyplňte první tři všechny, nebo žádnou. Viz [OIDC](../oidc/).

| Proměnná | Povinná | Výchozí | Význam |
| --- | --- | --- | --- |
| `OIDC_ISSUER` | ne | – | adresa poskytovatele identity (`https://`); po prvním přihlášení ji neměňte |
| `OIDC_CLIENT_ID` | ne | – | ID klienta u poskytovatele |
| `OIDC_CLIENT_SECRET` | ne | – | tajný klíč klienta |
| `OIDC_NAME` | ne | `SSO` | text na tlačítku „Přihlásit se přes …“, nejvýš 40 znaků |

## E-maily (SMTP)

Viz [SMTP](../smtp/).

| Proměnná | Povinná | Výchozí | Význam |
| --- | --- | --- | --- |
| `SMTP_HOST` | ne | – | SMTP server; když chybí, remio e-maily neposílá |
| `SMTP_PORT` | ne | `587` | 465 pro šifrování od začátku, jiný port musí umět STARTTLS |
| `SMTP_USER` | ne | – | přihlašovací jméno; jen spolu se `SMTP_PASSWORD` |
| `SMTP_PASSWORD` | ne | – | heslo; jen spolu se `SMTP_USER` |
| `SMTP_FROM` | se `SMTP_HOST` | – | odesílatel, například `remio <remio@example.com>` |

## Upozornění (push)

Viz [Upozornění (push)](../push/).

| Proměnná | Povinná | Výchozí | Význam |
| --- | --- | --- | --- |
| `PUSH_RELAY_TOKEN` | ne | – | klíč k push relay (`rr_…`) pro aplikace z App Store a Google Play |
| `PUSH_RELAY_URL` | ne | `https://push.remio.bitori.cz` | adresa push relay |
| `UNIFIEDPUSH_ALLOW_HOSTS` | ne | – | adresy pro UnifiedPush (ntfy), které smí být v soukromé síti, oddělené čárkou |
| `APNS_KEY_ID` | ne | – | ID klíče Apple; všechny čtyři `APNS_*` spolu |
| `APNS_TEAM_ID` | ne | – | ID týmu Apple Developer |
| `APNS_KEY_FILE` | ne | – | cesta ke klíči `.p8`, například `/secrets/AuthKey.p8` |
| `APNS_BUNDLE_ID` | ne | – | identifikátor vašeho buildu aplikace |
| `APNS_SANDBOX` | ne | `false` | `true` pro build spuštěný z Xcode |
| `FCM_SERVICE_ACCOUNT_FILE` | ne | – | cesta k JSON servisního účtu Firebase, například `/secrets/fcm.json` |
| `PUSH_MIN_GAP_MS` | ne | `30000` | nejkratší odstup tichých upozornění pro jedno zařízení v milisekundách; změny mezi nimi se spojí do jednoho |

Soubory s klíči patří do složky `secrets` vedle `docker-compose.yml`. Server ji vidí jako `/secrets`.

## Limity

| Proměnná | Povinná | Výchozí | Význam |
| --- | --- | --- | --- |
| `MAX_ATTACHMENT_BYTES` | ne | `26214400` (25 MB) | největší velikost přílohy v bajtech; při zvýšení upravte i limit v proxy |
| `AUTH_RATE_LIMIT_MAX` | ne | `20` | počet pokusů o přihlášení za minutu z jedné adresy |
| `SYNC_RATE_LIMIT_MAX` | ne | `120` | počet synchronizací za minutu z jedné adresy |
| `EXPORT_RATE_LIMIT_MAX` | ne | `5` | počet exportů a importů za minutu z jedné adresy |
| `SUBSCRIBE_RATE_LIMIT_MAX` | ne | `10` | počet nových odběrů kalendáře, připojení CalDAV a ručních obnovení za minutu z jedné adresy |
| `BOOKING_RATE_LIMIT_MAX` | ne | `10` | počet rezervací přes rezervační stránky za 10 minut z jedné adresy |

## Kalendář

| Proměnná | Povinná | Výchozí | Význam |
| --- | --- | --- | --- |
| `CALENDAR_KEY_FILE` | ne | `/secrets/calendar.key` | klíč, kterým server šifruje adresy odběrů a hesla k účtům CalDAV; vytvořte ho jednou příkazem `openssl rand -base64 32 > secrets/calendar.key`. Když soubor chybí, server si klíč vytvoří v datové složce. |

:::caution
Klíč kalendáře zálohujte spolu s `.env`. Bez něj server adresy odběrů a hesla CalDAV nepřečte a uživatelé je budou muset zadat znovu.
:::

## Nastavuje Docker Compose

Tyto hodnoty nastavuje `docker-compose.yml` nebo obraz serveru sám. V `.env` je neměňte: `DATABASE_URL`, `DATA_DIR`, `WEB_DIR`, `PORT`.
