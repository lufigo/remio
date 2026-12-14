---
title: HTTPS
description: Encrypted connections through the built-in Caddy or your own reverse proxy.
sidebar:
  order: 3
---

remio talks only over HTTPS. The server itself listens on port 3000 and only on `127.0.0.1`, so it is not reachable from outside. A proxy in front of it handles the certificate. You have two options.

## Option A: built-in Caddy

The simplest way, as long as nothing else on the server uses ports 80 and 443.

1. Point your domain's DNS record to the server and open ports 80 and 443.
2. Add to `.env`:

   ```bash
   SITE_ADDRESS=remio.example.com
   TRUST_PROXY=true
   ```

   `PUBLIC_URL` must match, that is `https://remio.example.com`.
3. Start the server with the `tls` profile:

   ```bash
   docker compose --profile tls up -d
   ```

Caddy gets a Let's Encrypt certificate and renews it by itself. Its configuration is in `ops/Caddyfile`: it passes live updates (SSE) and the WebSocket used by notes, and accepts requests up to 30 MB for attachments.

## Option B: your own reverse proxy

If you already use Nginx Proxy Manager, Traefik, Nginx or another proxy, start remio without the `tls` profile:

```bash
docker compose up -d
```

Add to `.env`:

```bash
TRUST_PROXY=true
```

**A proxy on the same machine** forwards requests to `http://127.0.0.1:3000`.

**A proxy on another machine** cannot reach `127.0.0.1`. Set the address and port the server should listen on instead:

```bash
REMIO_BIND=192.168.1.10:8092
```

The proxy then forwards to `http://192.168.1.10:8092`. Make this port reachable only by the proxy, not by the whole internet.

### What the proxy must support

- **WebSocket** – notes are edited live over a WebSocket.
- **SSE** (Server-Sent Events) – live task updates. The proxy must not buffer responses. The server sends an `X-Accel-Buffering: no` header, which Nginx honors.
- **Request bodies of at least 30 MB** – an attachment can be up to 25 MB.
- **The client address header** (`X-Forwarded-For`). Common proxies send it by default.

:::caution
Without `TRUST_PROXY=true` the server sees every request as coming from one address (the proxy's). Rate limiting then blocks all users at once and you get 429 errors. Only set `TRUST_PROXY=true` when nobody can reach the server except through the proxy.
:::

### Example: Nginx Proxy Manager

1. Add a **Proxy Host** for `remio.example.com`.
2. Set **Scheme** to `http`, and **Forward Hostname / IP** and **Forward Port** to where the server runs (`127.0.0.1` and `3000`, or the value from `REMIO_BIND`).
3. Turn on **Websockets Support**. Without it, notes will not open.
4. On the **SSL** tab, request a Let's Encrypt certificate and turn on **Force SSL**.

If uploading larger attachments fails with error 413, add `client_max_body_size 30m;` on the **Advanced** tab.

## Check

Open `https://remio.example.com` in your browser. You should see the remio sign-in page with a padlock in the address bar.
