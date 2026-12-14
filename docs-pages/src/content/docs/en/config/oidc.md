---
title: Sign-in with OIDC
description: Optional sign-in through an identity provider such as PocketID.
sidebar:
  order: 2
---

Besides email and password, you can sign in to remio through your own identity provider that supports OpenID Connect (OIDC), such as PocketID, Authentik or Keycloak. The sign-in page then shows a "Sign in with …" button.

OIDC is optional. Without it, only local accounts are available.

## 1. Create a client at your provider

At your provider, create a new OIDC client and allow these redirect URIs (callback URLs):

| For | Address |
| --- | --- |
| Web | `https://remio.example.com/api/v1/auth/web/callback` |
| Apps (Android, iPhone, iPad, Mac) | `cz.remio.app:/oauth` |

Replace `https://remio.example.com` with the `PUBLIC_URL` from your `.env`. remio uses a single client with a client secret and PKCE.

## 2. Fill in `.env`

```bash
OIDC_ISSUER=https://id.example.com
OIDC_CLIENT_ID=remio
OIDC_CLIENT_SECRET=secret-from-your-provider
OIDC_NAME=PocketID
```

| Variable | Meaning |
| --- | --- |
| `OIDC_ISSUER` | the provider's address (issuer), always `https://` |
| `OIDC_CLIENT_ID` | the client ID from step 1 |
| `OIDC_CLIENT_SECRET` | the client secret from step 1 |
| `OIDC_NAME` | the name on the button, `SSO` by default |

Set either all of the first three or none. Then restart the server:

```bash
docker compose up -d --force-recreate server
```

## Example: PocketID

1. In PocketID, open **OIDC Clients** and add a new client, named remio for example.
2. Put both addresses from the table above into **Callback URLs**.
3. Save the client and copy the **Client ID** and **Client Secret** into `.env`.
4. Use the address of your PocketID instance as `OIDC_ISSUER`, such as `https://id.example.com`.

## How OIDC accounts behave

- The first time someone signs in through OIDC, their remio account is created automatically, even when sign-up is off. The provider decides who may sign in.
- The name is taken from the provider on every sign-in.
- The email is stored only if the provider marks it as verified.
- If a local account with the same email already exists, the OIDC sign-in is refused. A local account is never merged with an OIDC one.

:::caution
Once anyone has signed in through OIDC, **do not change `OIDC_ISSUER`**. remio identifies OIDC accounts by the provider's address and the user's ID there. After a change, existing users could no longer sign in to their accounts.
:::

## When sign-in fails

- **Error after returning from the provider:** check that the redirect URIs match `PUBLIC_URL` exactly.
- **The server does not start:** look for `Invalid configuration` in the log (`docker compose logs server`). Usually one of the `OIDC_*` variables is missing or still holds a placeholder.
- **The administration shows the provider as unavailable:** the server cannot reach `OIDC_ISSUER` (DNS or network).
