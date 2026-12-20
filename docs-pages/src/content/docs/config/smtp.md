---
title: E-maily (SMTP)
description: Nastavení odesílání e-mailů pro pozvánky, zapomenuté heslo a ověření adresy.
sidebar:
  order: 3
---

remio umí posílat e-maily přes váš SMTP server. Je to volitelné. Bez SMTP vše funguje, jen odkazy na pozvánky a nová hesla předává administrátor ručně.

## Jaké e-maily remio posílá

| E-mail | Kdy přijde | Platnost odkazu |
| --- | --- | --- |
| Pozvánka | administrátor pozve nového uživatele | 7 dní |
| Nové heslo | uživatel klikne na **Zapomenuté heslo?** | 24 hodin |
| Ověření e-mailu | po registraci, pokud je zapnuté **Ověřovat e-mail** | 24 hodin |

V kalendáři posílá SMTP ještě:

| E-mail | Kdy přijde |
| --- | --- |
| Pozvánka na událost | někdo pozve hosta e-mailem, změní čas nebo místo, nebo událost zruší (viz [Sdílení a pozvánky](../../calendar/sharing/)) |
| Potvrzení rezervace | host si zarezervuje schůzku přes rezervační stránku, a když ji přesune nebo zruší (viz [Volný čas a rezervace](../../calendar/bookings/)) |
| Žádost o schůzku | hostitel dostane žádost ke schválení a host odpověď |

Bez SMTP pozvánky e-mailem a rezervační stránky nefungují. E-maily o přístupu jsou prostý text v češtině i angličtině zároveň a e-maily z kalendáře mají navíc přílohu `.ics`. Jiné e-maily (například upozornění na úkoly) remio neposílá.

## Nastavení

Do `.env` doplňte:

```bash
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=remio@example.com
SMTP_PASSWORD=heslo-k-postovni-schrance
SMTP_FROM=remio <remio@example.com>
```

| Proměnná | Význam |
| --- | --- |
| `SMTP_HOST` | adresa SMTP serveru, zapíná odesílání |
| `SMTP_PORT` | port, výchozí 587 |
| `SMTP_USER`, `SMTP_PASSWORD` | přihlášení k SMTP, vyplňte obě, nebo žádnou |
| `SMTP_FROM` | odesílatel, povinný spolu se `SMTP_HOST` |

Pak server restartujte:

```bash
docker compose up -d --force-recreate server
```

## Port 465, nebo 587

remio posílá e-maily jen šifrovaně:

- **Port 465** – šifrované spojení od začátku (implicitní TLS).
- **Jakýkoli jiný port** (obvykle 587) – server musí umět **STARTTLS**. Pokud ho nenabídne, e-mail se neodešle.

Nešifrovaný port 25 bez STARTTLS tedy nefunguje.

## Ověření

V administraci v části **Přihlašování** se ukáže, že SMTP je nastavené. Nejjednodušší zkouška je pozvat sami sebe na jinou adresu, nebo použít **Zapomenuté heslo?**.

Pokud e-mail nepřijde, podívejte se do logu:

```bash
docker compose logs server | grep "mail not sent"
```
