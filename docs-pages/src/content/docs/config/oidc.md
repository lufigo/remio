---
title: Přihlášení přes OIDC
description: Volitelné přihlášení přes poskytovatele identity, například PocketID.
sidebar:
  order: 2
---

Kromě e-mailu a hesla se můžete do remia přihlašovat přes vlastního poskytovatele identity, který podporuje OpenID Connect (OIDC), například PocketID, Authentik nebo Keycloak. Na přihlašovací stránce pak přibude tlačítko „Přihlásit se přes …“.

OIDC je volitelné. Bez něj fungují jen místní účty.

## 1. Založte klienta u poskytovatele

U poskytovatele vytvořte nového OIDC klienta a povolte tyto adresy pro přesměrování (redirect URI, callback URL):

| Pro | Adresa |
| --- | --- |
| Web | `https://remio.example.com/api/v1/auth/web/callback` |
| Aplikace (Android, iPhone, iPad, Mac) | `cz.remio.app:/oauth` |

Místo `https://remio.example.com` použijte hodnotu `PUBLIC_URL` ze svého `.env`. remio používá jednoho klienta s tajným klíčem (client secret) a PKCE.

## 2. Doplňte `.env`

```bash
OIDC_ISSUER=https://id.example.com
OIDC_CLIENT_ID=remio
OIDC_CLIENT_SECRET=tajny-klic-od-poskytovatele
OIDC_NAME=PocketID
```

| Proměnná | Význam |
| --- | --- |
| `OIDC_ISSUER` | adresa poskytovatele (issuer), vždy `https://` |
| `OIDC_CLIENT_ID` | ID klienta z kroku 1 |
| `OIDC_CLIENT_SECRET` | tajný klíč klienta z kroku 1 |
| `OIDC_NAME` | název na tlačítku, výchozí „SSO“ |

První tři musí být vyplněné všechny, nebo žádná. Pak server restartujte:

```bash
docker compose up -d --force-recreate server
```

## Příklad: PocketID

1. V PocketID otevřete **OIDC Clients** a přidejte nového klienta, třeba s názvem remio.
2. Do **Callback URLs** vložte obě adresy z tabulky výše.
3. Klienta uložte a zkopírujte **Client ID** a **Client Secret** do `.env`.
4. Jako `OIDC_ISSUER` použijte adresu vaší instance PocketID, například `https://id.example.com`.

## Jak se OIDC účty chovají

- Při prvním přihlášení přes OIDC se účet v remiu založí sám, i když je registrace vypnutá. O tom, kdo se smí přihlásit, rozhoduje poskytovatel.
- Jméno se při každém přihlášení převezme od poskytovatele.
- E-mail se uloží jen tehdy, když ho poskytovatel označí jako ověřený.
- Pokud už v remiu existuje místní účet se stejným e-mailem, přihlášení přes OIDC se odmítne. Místní účet se s OIDC účtem nespojí.

:::caution
Jakmile se přes OIDC někdo přihlásí, **neměňte `OIDC_ISSUER`**. remio pozná OIDC účty podle adresy poskytovatele a ID uživatele u něj. Po změně adresy by se stávající uživatelé k svým účtům nepřihlásili.
:::

## Když přihlášení nefunguje

- **Chyba po návratu od poskytovatele:** zkontrolujte, že adresy pro přesměrování přesně odpovídají `PUBLIC_URL`.
- **Server nenastartuje:** v logu (`docker compose logs server`) hledejte `Invalid configuration`. Nejčastěji chybí jedna z proměnných `OIDC_*` nebo zůstala zástupná hodnota.
- **Administrace hlásí poskytovatele jako nedostupného:** server se nedostane na `OIDC_ISSUER` (DNS nebo síť).
