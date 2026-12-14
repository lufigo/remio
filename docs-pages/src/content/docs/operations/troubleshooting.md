---
title: Řešení potíží
description: Časté problémy se serverem remio a jak je opravit.
sidebar:
  order: 5
---

## Nejdřív se podívejte do logu

Většinu problémů prozradí log serveru. V adresáři s `docker-compose.yml` spusťte:

```bash
docker compose logs -f server
```

Log neobsahuje obsah úkolů ani přihlašovací tokeny, můžete ho bez obav poslat při hlášení chyby.

Rychlá kontrola, že server žije (na samotném serveru):

```bash
curl localhost:3000/health
```

Stav jednotlivých služeb (databáze, přihlášení, push) ukazuje také [administrace](../admin/) na stránce **Přehled**.

## Server nenastartuje

**V logu je `Invalid configuration`.** V souboru `.env` je chybná nebo zástupná hodnota. Zpráva říká, která proměnná to je. Server odmítne například hodnoty `change-me` z ukázkového souboru nebo `PUBLIC_URL` bez `https`. Přehled proměnných je v [Proměnné prostředí](../../config/env/).

**Server padá hned po startu kvůli složce `secrets`.** Server v kontejneru běží jako uživatel s uid 1000 a musí složku `secrets` číst. Opravíte to takto:

```bash
sudo chown -R 1000:1000 secrets
docker compose up -d --force-recreate server
```

## Přihlášení nefunguje

- **Přihlášení přes OIDC skončí chybou 401.** U poskytovatele přihlášení chybí povolená adresa pro návrat (redirect URI), nebo se liší od `PUBLIC_URL`. Viz [OIDC](../../config/oidc/).
- **Administrace neukazuje poskytovatele přihlášení jako v provozu.** Server se k němu nedostane. Zkontrolujte DNS a síť serveru a hodnotu `OIDC_ISSUER`.
- **Aplikace hlásí, že server neodpovídá.** Adresa musí začínat `https://`. Aplikace se k serveru přes nešifrované HTTP nepřipojí.

## Za reverzní proxy

Pokud před remiem běží vlastní proxy (Nginx, Nginx Proxy Manager, Traefik a podobně), hlídejte tři věci.

**Všichni dostávají chybu 429.** V `.env` chybí `TRUST_PROXY=true`. Server pak vidí všechny klienty pod adresou proxy a omezení počtu požadavků je zablokuje společně. Nastavte proměnnou a server restartujte:

```bash
docker compose up -d --force-recreate server
```

**Poznámky se nenačtou nebo se neukládají.** Editor poznámek používá WebSocket. Proxy ho musí propouštět (v Nginx Proxy Manageru zapněte **Websockets Support**). Adresa, na které web otevíráte, se navíc musí shodovat s `PUBLIC_URL`, jinak server spojení odmítne.

**Změny z jiných zařízení nepřicházejí samy, až po obnovení stránky.** Živé změny chodí přes dlouhé spojení (Server-Sent Events). Proxy nesmí odpovědi ukládat do vyrovnávací paměti (bufferovat) a nesmí spojení ukončit dřív než asi po minutě nečinnosti. Server posílá každých 25 sekund signál, že žije. Přibalený Caddy je nastavený správně.

## Další potíže

| Příznak | Co zkontrolovat |
|---|---|
| Push nechodí | stav push v administraci, v logu hlášku `push delivery failed`; viz [Upozornění (push)](../../config/push/) |
| Nahrání přílohy končí chybou `507 storage_full` | na serveru došlo místo na disku; synchronizace dál funguje, uvolněte místo |
| Nahrání velkého souboru selže | proxy omezuje velikost požadavku; přibalený Caddy pouští až 30 MB |
| Uživatel se nemůže přihlásit, i když zná heslo | podívejte se v administraci, jestli není zablokovaný |
