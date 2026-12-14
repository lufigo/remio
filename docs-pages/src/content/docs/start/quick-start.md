---
title: Rychlý start
description: Nejkratší cesta od prázdného serveru k první synchronizaci.
sidebar:
  order: 3
---

Tahle stránka shrnuje celou instalaci v pěti krocích. Podrobnosti najdete na odkazovaných stránkách.

## 1. Připravte server

Potřebujete linuxový server s Dockerem, doménu (třeba `remio.example.com`) nasměrovanou na server a otevřené porty 80 a 443. Viz [Požadavky](../../install/requirements/).

## 2. Spusťte remio

```bash
git clone https://github.com/lufigo/remio.git
cd remio
cp .env.example .env
```

V souboru `.env` vyplňte aspoň:

- `POSTGRES_PASSWORD` – silné heslo k databázi,
- `PUBLIC_URL` – adresa serveru, třeba `https://remio.example.com`,
- `TOKEN_SIGNING_KEY` – vygenerujte příkazem `openssl rand -base64 32`,
- `SITE_ADDRESS=remio.example.com` a `TRUST_PROXY=true` pro HTTPS přes vestavěný Caddy.

Řádky `OIDC_*` nechte zakomentované, přihlášení přes poskytovatele identity můžete zapnout později. Pak server spusťte:

```bash
docker compose pull
docker compose --profile tls up -d
```

Podrobně v [Instalace přes Docker Compose](../../install/docker-compose/) a [HTTPS](../../install/https/).

## 3. Otevřete web a založte účet

Otevřete v prohlížeči adresu serveru a vytvořte si účet. **První účet na serveru se stane administrátorem**, proto to udělejte hned. Viz [První přihlášení](../../install/first-login/).

## 4. Nainstalujte aplikaci

Nainstalujte remio do telefonu, tabletu nebo Macu: [Android](../../apps/android/), [iPhone a iPad](../../apps/iphone-ipad/), [Mac](../../apps/mac/). Web nic instalovat nepotřebuje, viz [Web](../../apps/web/).

## 5. Připojte aplikaci

Na přihlašovací obrazovce zadejte adresu serveru (`https://remio.example.com`), pak e-mail a heslo. Aplikace stáhne vaše data a od té chvíle se synchronizuje sama.

## Co dál

- Pozvěte další lidi: [Účty a registrace](../../config/accounts/).
- Zapněte upozornění, aby se aplikace synchronizovaly i na pozadí: [Upozornění (push)](../../config/push/).
- Nastavte e-maily pro pozvánky a zapomenuté heslo: [SMTP](../../config/smtp/).
