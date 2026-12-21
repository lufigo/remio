---
title: Environment variables
description: All server settings in the .env file.
sidebar:
  order: 6
---

The server is configured in the `.env` file next to `docker-compose.yml`. The template is `.env.example`. Restart the server after every change:

```bash
docker compose up -d --force-recreate server
```

If a value is wrong, the server does not start and its log (`docker compose logs server`) shows `Invalid configuration` with the variable name. The server rejects the `change-me` placeholders from the template.

## Basics

| Variable | Required | Default | Meaning |
| --- | --- | --- | --- |
| `POSTGRES_PASSWORD` | yes | – | database password; choose it before the first start |
| `PUBLIC_URL` | yes | – | the public server address, such as `https://remio.example.com`; used in email links and for OIDC sign-in |
| `TOKEN_SIGNING_KEY` | yes | – | secret key for signing sign-ins, at least 32 characters (`openssl rand -base64 32`) |
| `REMIO_TAG` | no | `latest` | server image version, such as `1.0.1` |

## Network and HTTPS

| Variable | Required | Default | Meaning |
| --- | --- | --- | --- |
| `SITE_ADDRESS` | with Caddy | `localhost` | domain for the built-in Caddy (`tls` profile), such as `remio.example.com` |
| `TRUST_PROXY` | behind a proxy | `false` | the address or subnet of the reverse proxy (Nginx Proxy Manager…) as the server sees it; separate several with commas. A number of hops does not work. `true` trusts every hop, so a client that reaches the server past the proxy can make up its address |
| `REMIO_BIND` | no | `127.0.0.1:3000` | address and port the server listens on; for a proxy on another machine, for example `192.168.1.10:8092` |

Details in [HTTPS](../../install/https/).

## Sign-in with OIDC

Set either all of the first three or none. See [OIDC](../oidc/).

| Variable | Required | Default | Meaning |
| --- | --- | --- | --- |
| `OIDC_ISSUER` | no | – | the identity provider's address (`https://`); do not change it after the first sign-in |
| `OIDC_CLIENT_ID` | no | – | client ID at the provider |
| `OIDC_CLIENT_SECRET` | no | – | client secret |
| `OIDC_NAME` | no | `SSO` | text on the "Sign in with …" button, up to 40 characters |

## Email (SMTP)

See [Email (SMTP)](../smtp/).

| Variable | Required | Default | Meaning |
| --- | --- | --- | --- |
| `SMTP_HOST` | no | – | SMTP server; without it remio sends no email |
| `SMTP_PORT` | no | `587` | 465 for TLS from the start, any other port must support STARTTLS |
| `SMTP_USER` | no | – | login name; only together with `SMTP_PASSWORD` |
| `SMTP_PASSWORD` | no | – | password; only together with `SMTP_USER` |
| `SMTP_FROM` | with `SMTP_HOST` | – | sender, such as `remio <remio@example.com>` |

## Push notifications

See [Push notifications](../push/).

| Variable | Required | Default | Meaning |
| --- | --- | --- | --- |
| `PUSH_RELAY_TOKEN` | no | – | push relay token (`rr_…`) for apps from the App Store and Google Play |
| `PUSH_RELAY_URL` | no | `https://push.remio.bitori.cz` | push relay address |
| `UNIFIEDPUSH_ALLOW_HOSTS` | no | – | comma-separated UnifiedPush (ntfy) hosts that may be on a private network |
| `APNS_KEY_ID` | no | – | Apple key ID; set all four `APNS_*` together |
| `APNS_TEAM_ID` | no | – | Apple Developer team ID |
| `APNS_KEY_FILE` | no | – | path to the `.p8` key, such as `/secrets/AuthKey.p8` |
| `APNS_BUNDLE_ID` | no | – | identifier of your app build |
| `APNS_SANDBOX` | no | `false` | `true` for a build run from Xcode |
| `FCM_SERVICE_ACCOUNT_FILE` | no | – | path to the Firebase service account JSON, such as `/secrets/fcm.json` |
| `PUSH_MIN_GAP_MS` | no | `30000` | minimum gap between silent notifications to one device, in milliseconds; changes in between are combined into one |

Key files go into the `secrets` folder next to `docker-compose.yml`. The server sees it as `/secrets`.

## Limits

| Variable | Required | Default | Meaning |
| --- | --- | --- | --- |
| `MAX_ATTACHMENT_BYTES` | no | `26214400` (25 MB) | maximum attachment size in bytes; if you raise it, raise the proxy limit too |
| `AUTH_RATE_LIMIT_MAX` | no | `20` | sign-in attempts per minute from one address |
| `SYNC_RATE_LIMIT_MAX` | no | `120` | syncs per minute from one address |
| `EXPORT_RATE_LIMIT_MAX` | no | `5` | exports and imports per minute from one address |
| `SUBSCRIBE_RATE_LIMIT_MAX` | no | `10` | new calendar subscriptions, CalDAV connections and manual refreshes per minute from one address |
| `BOOKING_RATE_LIMIT_MAX` | no | `10` | bookings on booking pages per 10 minutes from one address |

## Calendar

| Variable | Required | Default | Meaning |
| --- | --- | --- | --- |
| `CALENDAR_KEY_FILE` | no | `/secrets/calendar.key` | the key the server encrypts subscription addresses and CalDAV passwords with; create it once with `openssl rand -base64 32 > secrets/calendar.key`. Without the file the server makes a key in its data folder. |

:::caution
Back up the calendar key together with `.env`. Without it the server cannot read subscription addresses and CalDAV passwords, and users have to enter them again.
:::

## Set by Docker Compose

These values are set by `docker-compose.yml` or the server image. Do not change them in `.env`: `DATABASE_URL`, `DATA_DIR`, `WEB_DIR`, `PORT`.
