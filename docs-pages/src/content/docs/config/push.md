---
title: Upozornění (push)
description: K čemu jsou upozornění push a jaké máte možnosti, jak je zapnout.
sidebar:
  order: 4
---

Upozornění push dávají aplikaci vědět, že se na serveru něco změnilo. Aplikace se pak synchronizuje hned, i když zrovna neběží. Díky nim se třeba dozvíte, že vám někdo přiřadil úkol.

## Bez push

Push je volitelné. remio bez něj funguje dál:

- **Připomínky zvoní vždy.** Plánuje si je přímo zařízení, push k nim není potřeba.
- Otevřená aplikace a web dostávají změny hned.
- Aplikace na pozadí se o změnách dozví až při příštím otevření nebo při pravidelné synchronizaci.

## Možnosti

Server vybírá cestu zvlášť pro Apple a pro Google: nejdřív vlastní klíče, pokud je máte, jinak push relay, pokud máte klíč k relay. Android navíc umí UnifiedPush.

### Push relay (pro aplikace z App Store a Google Play)

Aplikace z App Store a Google Play dostávají upozornění jen přes klíče vydavatele aplikace. Váš server je nemá, a proto posílá upozornění přes **push relay**. Stačí získat klíč a vložit ho do `.env`:

```bash
PUSH_RELAY_TOKEN=rr_...
```

Postup, tarify a co relay vidí najdete na stránce [Push relay](../push-relay/).

### Vlastní klíče APNs a FCM (jen pro vlastní build aplikace)

Pokud si aplikaci sestavujete sami pod vlastním identifikátorem, můžete posílat upozornění přímo přes Apple (APNs) a Google (FCM). S aplikacemi z obchodů to nefunguje, ty potřebují relay.

Soubory s klíči uložte do složky `secrets` vedle `docker-compose.yml` a doplňte `.env`:

```bash
# Apple: všechny čtyři, nebo žádnou
APNS_KEY_ID=ABC123DEFG
APNS_TEAM_ID=TEAM123456
APNS_KEY_FILE=/secrets/AuthKey.p8
APNS_BUNDLE_ID=com.example.remio
# jen pro build spuštěný z Xcode
#APNS_SANDBOX=true

# Google
FCM_SERVICE_ACCOUNT_FILE=/secrets/fcm.json
```

Vlastní klíče mají přednost před relay. Můžete je kombinovat: třeba vlastní klíč pro Android a relay pro Apple.

### UnifiedPush na Androidu (bez Googlu)

Telefony s Androidem bez služeb Google (například GrapheneOS nebo /e/OS) mohou dostávat upozornění přes **UnifiedPush**. Potřebují aplikaci, která upozornění doručuje, například [ntfy](https://ntfy.sh). Aplikace remio ji použije sama, když v telefonu nejsou služby Google. V nastavení aplikace jde UnifiedPush zvolit i na telefonu se službami Google.

Na serveru se nic nastavovat nemusí. Server posílá upozornění přímo na adresu, kterou si telefon zvolí, bez relay. Zprávy jsou šifrované.

Z bezpečnostních důvodů server posílá jen na veřejné adresy s HTTPS. Pokud provozujete ntfy ve vlastní síti na neveřejné adrese, povolte ji v `.env`:

```bash
UNIFIEDPUSH_ALLOW_HOSTS=ntfy.lan
```

Více adres oddělte čárkou. I takový ntfy musí být dostupný přes HTTPS.

## Po změně

Po úpravě `.env` server restartujte:

```bash
docker compose up -d --force-recreate server
```

Stav upozornění ukazuje administrace v **Přehledu** u položek Push APNs, Push FCM a Push relay.
