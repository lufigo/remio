# remio – provoz

Návod pro správce instance. Vše běží v Dockeru (`docker-compose.yml`): `server` (API, sync, web, administrace), `postgres` a volitelně `caddy` (TLS). Server je navržený pro jednu instanci (zámky a omezení push jsou v paměti procesu), neškáluje se na víc replik.

## První spuštění
1. `cp .env.example .env` a doplň hodnoty. Žádné `change-me` (server s nimi nenastartuje), `PUBLIC_URL` a `OIDC_ISSUER` musí být `https`. OIDC je ve vzoru zakomentované, bez něj jsou jen místní účty.
   - `TOKEN_SIGNING_KEY`: `openssl rand -base64 32`
   - `POSTGRES_PASSWORD`: silné heslo (po prvním startu už jde změnit jen obnovou databáze)
2. V PocketID založ klienta (OIDC, PKCE) a nastav `OIDC_CLIENT_ID` a `OIDC_CLIENT_SECRET`. Povolené redirect URI: `PUBLIC_URL/api/v1/auth/web/callback` pro web a adresa, kterou použije nativní aplikace.
3. `docker compose up -d --build`. Migrace databáze proběhnou při startu serveru.
4. Zkontroluj `curl localhost:3000/health` (server naslouchá jen na `127.0.0.1:3000`).
5. **První přihlášený uživatel se stane administrátorem.** Přihlas se tedy sám dřív, než instanci někomu sdělíš.

### Zkušební prohlídka webu po nasazení
Otevři `PUBLIC_URL` v prohlížeči a projdi:
1. Přihlášení přes PocketID (vrátí tě do aplikace, v administraci jsi jako první uživatel administrátor).
2. Vytvoř seznam, úkol s datem a časem, značku a podúkol, v detailu zkus opakování (splnění posune datum).
3. Smaž úkol a obnov ho z Koše, nahraj a stáhni přílohu, v Nastavení stáhni export.
4. Druhý účet: sdílej seznam (Sdílení), přiřaď úkol a zkontroluj, že změna dorazí druhému uživateli bez obnovení stránky (SSE).
5. Administrace (`#/admin`): přehled (PocketID v provozu, disk), uživatelé, zařízení, zálohy. Spusť `./ops/backup.sh` a ověř „Poslední záloha“.
6. Telefon: stejná adresa, tlačítko s nabídkou, tmavý režim podle systému.

## TLS (Caddy, D-022)
Klienti smí mluvit jen přes HTTPS. Caddy je v profilu `tls`:
1. DNS záznam domény ukazuje na hostitele, porty 80 a 443 jsou dostupné.
2. V `.env`: `SITE_ADDRESS=remio.example.com` a `TRUST_PROXY=true` (rate limity pak fungují na skutečné adrese klienta; s vestavěným Caddy je to bezpečné, protože port serveru je jen na `127.0.0.1`). Za vlastní proxy na jiném stroji dej místo `true` její adresu nebo podsíť, víc jich odděl čárkou. Počet proxy (`1`, `2`) nefunguje, Fastify pak nevěří žádné. `true` s portem dostupným mimo proxy by klientovi dovolilo adresu vymyslet a obejít nebo zneužít omezení (například zablokovat CalDAV cizí adrese).
3. `docker compose --profile tls up -d`. Certifikát vydá a obnovuje Caddy sám, přidává HSTS.
4. Port `3000` zůstává vázaný jen na `127.0.0.1`, zvenku jde všechno přes Caddy. Proxy nechává SSE proudit a omezuje tělo požadavku na 30 MB.

Bez `TRUST_PROXY` za proxy by všichni klienti sdíleli jednu adresu a omezení počtu požadavků by je zablokovalo společně.

## Push (volitelné, D-021)
Klíče patří do `./secrets` (git je ignoruje, do kontejneru se připojí jen pro čtení jako `/secrets`):
- APNs: soubor `.p8`, v `.env` všechny čtyři `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_KEY_FILE=/secrets/AuthKey.p8`, `APNS_BUNDLE_ID` (nebo žádnou). Vývojové sestavení aplikace potřebuje `APNS_SANDBOX=true`. Na weby-de nastaveno 2026-12-12: klíč z Apple Developer (Keys, služba APNs) v `/opt/remio/secrets/AuthKey.p8` (vlastník uid 1000, práva 600), `APNS_BUNDLE_ID=cz.remio.app`, `APNS_SANDBOX=false` pro TestFlight a App Store. Server klíč čte při startu; úspěch nehlásí, chyby doručení loguje jako `push delivery failed`. Po změně `docker compose up -d --force-recreate server`, ne `pull`.
- FCM: JSON servisního účtu jako `FCM_SERVICE_ACCOUNT_FILE=/secrets/fcm.json`.
- Kalendář (D-100): `secrets/calendar.key` (`openssl rand -base64 32 > secrets/calendar.key`, vlastník uid 1000) šifruje adresy odebíraných kalendářů a později hesla CalDAV. Bez souboru si ho server vytvoří v `DATA_DIR` (svazek `data`, zálohuje se s daty). Klíč zálohuj zvlášť od databáze; bez něj se adresy musí zadat znovu.
- Relay (D-084): bez vlastních klíčů pro platformu jde push přes push relay, token `rr_…` patří do `PUSH_RELAY_TOKEN`. Vlastní klíče mají pro svou platformu přednost. Server si zařízení na relay registruje sám při prvním pushi (tabulka `relay_devices`) a úloha `relay-sweep` každých 6 hodin odregistruje tokeny odhlášených zařízení. Stav je v administraci jako „Push relay“: varování znamená vyčerpaný limit zařízení nebo pushů na relay.
Stav klíčů ukazuje přehled v administraci. Bez klíčů fungují SSE a lokální připomínky, jen se zařízení v pozadí neprobudí.

## Každodenní provoz
- Logy: `docker compose logs -f server`. Neobsahují obsah úkolů, tokeny ani query stringy.
- Aktualizace ze zdrojáků: `git pull && docker compose up -d --build`. Migrace se spustí při startu, před větší aktualizací udělej zálohu.
- Aktualizace z image (D-044): `docker compose pull && docker compose up -d`. Verzi lze připnout proměnnou `REMIO_TAG` v `.env` (např. `REMIO_TAG=1.2.3`), výchozí je `latest`.
- Vydání: na tag `v1.2.3` proběhnou testy, potom job `gate` počká na schválení v environmentu `release` (Actions, Review deployments). Po schválení se image postaví nativně pro `linux/amd64` i `linux/arm64` (hostované runnery zdarma pro veřejná repa) a jedním tagem (`1.2.3`, `1.2`, `latest`) se pushne do `ghcr.io/lufigo/remio`. Tag vzniká jen po souhlasu majitele. Environment musí existovat se schvalovatelem dřív než první tag, jinak ho GitHub vytvoří bez ochrany. Balíček musí být veřejný (nastavení balíčku, v organizaci musí být povolená veřejná viditelnost), potom nepotřebuje `docker login`.
- Zablokování uživatele a odhlášení zařízení: administrace (web, `#/admin`). Platí okamžitě, otevřené SSE se zavře.
- Přehled v administraci: počty, přílohy a disk, stav služeb, údržba, poslední záloha.

## Zálohy a obnova (D-025)
Zálohuje se databáze i přílohy. Skripty jsou v `ops/` a běží na hostiteli v adresáři s `docker-compose.yml`.

```bash
./ops/backup.sh                 # vytvoří backups/db-<čas>.dump a backups/data-<čas>.tar
./ops/backup.sh /mnt/zalohy     # jiný cílový adresář
```
Databáze se vypíše dřív než soubory. Přílohy se jen přidávají, takže záloha souborů vždy pokrývá vše, na co dump odkazuje. Čas poslední zálohy ukáže administrace.

Plánování (cron na hostiteli, každý den ve 2:30, uchová 14 dní):
```cron
30 2 * * * cd /cesta/k/remio && ./ops/backup.sh /mnt/zalohy && find /mnt/zalohy -name 'db-*' -mtime +14 -delete && find /mnt/zalohy -name 'data-*' -mtime +14 -delete
```
Zálohy ukládej mimo hostitele a obsahují osobní data, drž je v soukromí.

Obnova (**smaže současná data**, proto vyžaduje `--yes`):
```bash
./ops/restore.sh backups/db-<čas>.dump backups/data-<čas>.tar --yes
```
Zastaví server, vytvoří databázi znovu, nahraje dump a soubory a server spustí (dožene případné migrace). Klienti po obnově starší databáze udělají plný resync, protože jejich kurzor může být před stavem serveru. **Obnovu si vyzkoušej předem** na jiném počítači, záloha, kterou jsi nikdy neobnovil, je jen naděje.

Co se nezálohuje: `.env` a `./secrets`. Ulož si je zvlášť (správce hesel).

## Úklid smazaných položek (D-015)
Server každých 6 hodin (a na požádání v administraci) fyzicky smaže vše, co bylo smazáno před více než 30 dny, včetně navázaných záznamů a souborů příloh. Smazaný seznam odnese všechny své úkoly, značky a přílohy. Soubory bez záznamu v databázi starší než den (zbytky po chybě nebo přerušeném nahrávání) se také odstraní.

Po úklidu server pozná, že klient, který se synchronizoval naposledy před více než 30 dny, mohl přijít o informaci o smazání, a vrátí mu `410 cursor_expired`. Klient pak udělá plný resync (D-037).

## Export dat
- Uživatel: `GET /api/v1/me/export` (v aplikaci v nastavení), jen jeho seznamy.
- Administrátor: administrace, Zálohy a export, nebo `GET /api/v1/admin/export` (volitelně `?user_id=`).
ZIP obsahuje `data.json` (formát `remio-export`, verze 1) a přílohy v `attachments/<id>/`. Neobsahuje tokeny, interní značky ani identity z PocketID. Slouží k přenositelnosti dat, **ne jako záloha** (ta je výše).

## Řešení potíží
| Příznak | Příčina |
|---|---|
| Server nenastartuje, v logu `Invalid configuration` | chybná nebo zástupná hodnota v `.env`, zpráva říká kterou |
| Přihlášení skončí chybou 401 | v PocketID chybí redirect URI, nebo se liší `PUBLIC_URL` |
| Za proxy `429` u všech klientů | chybí nebo nesedí `TRUST_PROXY` (adresa proxy, ne číslo) |
| Push nechodí | stav klíčů v administraci, v logu `push delivery failed`, u iOS sandbox vs. produkce |
| `507 storage_full` při nahrávání | plný disk, sync dál funguje, uvolni místo |
| Administrace neukazuje PocketID | server se nedostane na `OIDC_ISSUER` (DNS, síť) |
