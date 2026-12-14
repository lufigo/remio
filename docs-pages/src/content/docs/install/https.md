---
title: HTTPS
description: Šifrované spojení přes vestavěný Caddy nebo přes vlastní reverzní proxy.
sidebar:
  order: 3
---

remio komunikuje jen přes HTTPS. Server sám naslouchá na portu 3000 a jen na adrese `127.0.0.1`, takže zvenku není vidět. Před něj patří proxy, která zařídí certifikát. Máte dvě možnosti.

## Možnost A: vestavěný Caddy

Nejjednodušší cesta, pokud na serveru neběží jiný web na portech 80 a 443.

1. Nasměrujte DNS záznam domény na server a otevřete porty 80 a 443.
2. Do `.env` doplňte:

   ```bash
   SITE_ADDRESS=remio.example.com
   TRUST_PROXY=true
   ```

   `PUBLIC_URL` musí odpovídat, tedy `https://remio.example.com`.
3. Spusťte server s profilem `tls`:

   ```bash
   docker compose --profile tls up -d
   ```

Caddy si certifikát od Let's Encrypt vyřídí a obnovuje sám. Nastavení najdete v `ops/Caddyfile`: propouští živé změny (SSE) i WebSocket pro poznámky a přijme požadavek až do 30 MB kvůli přílohám.

## Možnost B: vlastní reverzní proxy

Pokud už používáte Nginx Proxy Manager, Traefik, Nginx nebo jinou proxy, spusťte remio bez profilu `tls`:

```bash
docker compose up -d
```

Do `.env` doplňte:

```bash
TRUST_PROXY=true
```

**Proxy na stejném stroji** posílá požadavky na `http://127.0.0.1:3000`.

**Proxy na jiném stroji** nedosáhne na `127.0.0.1`. Nastavte proto, na které adrese a portu má server naslouchat:

```bash
REMIO_BIND=192.168.1.10:8092
```

Proxy pak posílá požadavky na `http://192.168.1.10:8092`. Port zpřístupněte jen proxy, ne celému internetu.

### Co musí proxy umět

- **WebSocket** – poznámky se upravují živě přes WebSocket.
- **SSE** (Server-Sent Events) – živé změny úkolů. Proxy nesmí odpovědi ukládat do vyrovnávací paměti. Server posílá hlavičku `X-Accel-Buffering: no`, kterou Nginx respektuje.
- **Velikost požadavku aspoň 30 MB** – příloha může mít až 25 MB.
- **Hlavička s adresou klienta** (`X-Forwarded-For`). Běžné proxy ji posílají samy.

:::caution
Bez `TRUST_PROXY=true` server považuje všechny požadavky za požadavky z jedné adresy (z proxy). Omezení počtu požadavků pak zablokuje všechny uživatele najednou a uvidíte chybu 429. `TRUST_PROXY=true` ale nastavujte jen tehdy, když na server opravdu nikdo nemůže přistoupit mimo proxy.
:::

### Příklad: Nginx Proxy Manager

1. Přidejte **Proxy Host** s doménou `remio.example.com`.
2. **Scheme** `http`, **Forward Hostname / IP** a **Forward Port** podle toho, kde server běží (`127.0.0.1` a `3000`, nebo hodnota z `REMIO_BIND`).
3. Zapněte **Websockets Support**. Bez něj se poznámky neotevřou.
4. Na záložce **SSL** si vyžádejte certifikát Let's Encrypt a zapněte **Force SSL**.

Pokud by nahrávání větších příloh končilo chybou 413, přidejte v záložce **Advanced** řádek `client_max_body_size 30m;`.

## Ověření

Otevřete v prohlížeči `https://remio.example.com`. Měla by se ukázat přihlašovací stránka remia se zámkem v adresním řádku.
