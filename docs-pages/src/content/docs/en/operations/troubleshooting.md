---
title: Troubleshooting
description: Common problems with a remio server and how to fix them.
sidebar:
  order: 5
---

## Start with the log

The server log gives away most problems. In the directory with `docker-compose.yml`, run:

```bash
docker compose logs -f server
```

The log contains no task content and no sign-in tokens, so it is safe to share when you report a bug.

A quick check that the server is alive (on the server itself):

```bash
curl localhost:3000/health
```

The **Overview** page of the [administration](../admin/) also shows the state of each service (database, sign-in, push).

## The server does not start

**The log says `Invalid configuration`.** Your `.env` file has a wrong or placeholder value. The message names the variable. The server refuses, for example, the `change-me` values from the example file, or a `PUBLIC_URL` without `https`. All variables are listed in [Environment variables](../../config/env/).

**The server crashes right after start because of the `secrets` folder.** Inside the container the server runs as a user with uid 1000 and must be able to read the `secrets` folder. Fix it like this:

```bash
sudo chown -R 1000:1000 secrets
docker compose up -d --force-recreate server
```

## Sign-in does not work

- **Signing in with OIDC ends with error 401.** The sign-in provider is missing the allowed return address (redirect URI), or it does not match `PUBLIC_URL`. See [OIDC](../../config/oidc/).
- **The administration does not show the sign-in provider as running.** The server cannot reach it. Check the server's DNS and network and the `OIDC_ISSUER` value.
- **An app says the server is not responding.** The address must start with `https://`. The apps do not connect over unencrypted HTTP.

## Behind a reverse proxy

If you run your own proxy in front of remio (Nginx, Nginx Proxy Manager, Traefik and so on), watch for three things.

**Everyone gets error 429.** `TRUST_PROXY=true` is missing from `.env`. The server then sees every client as the proxy's address and its rate limit blocks them all together. Set the variable and restart the server:

```bash
docker compose up -d --force-recreate server
```

**Notes do not load or do not save.** The note editor uses a WebSocket. Your proxy has to pass it through (in Nginx Proxy Manager, turn on **Websockets Support**). The address you open the web app at must also match `PUBLIC_URL`, otherwise the server rejects the connection.

**Changes from other devices only show up after a reload.** Live changes come through a long-lived connection (Server-Sent Events). The proxy must not buffer the response, and must not close the connection before about a minute of inactivity. The server sends a keep-alive signal every 25 seconds. The bundled Caddy is already set up correctly.

## Other problems

| Symptom | What to check |
|---|---|
| Push does not arrive | push status in the administration, `push delivery failed` in the log; see [Push notifications](../../config/push/) |
| Uploading an attachment fails with `507 storage_full` | the server's disk is full; sync keeps working, free up some space |
| Uploading a large file fails | your proxy limits the request size; the bundled Caddy allows up to 30 MB |
| A user cannot sign in even with the right password | check in the administration whether they are blocked |
