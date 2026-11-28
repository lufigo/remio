# AGENTS.md

Pravidla pro AI agenty i lidi pracující v tomto repozitáři. Stav projektu je v `CLAUDE.md`, účel v `docs/PROJECT.md`, architektura v `docs/DESIGN.md`.

## Přehled
remio – aplikace na úkoly a připomínky ve stylu Apple Reminders. Server (API + administrace) v TypeScriptu, offline-first nativní klienty (Swift, Kotlin). Repo je zatím prázdné, začíná se serverem.

## Struktura repa (plánovaná, monorepo)
```
server/    – API (Fastify), sync, auth, Postgres migrace (Drizzle)
web/       – webový klient a administrace
api/       – OpenAPI spec (zdroj pravdy) a generované klienty
apple/     – SwiftUI klient (iPad, iPhone, Mac)
android/   – Kotlin/Compose klient
docs/      – projektová dokumentace
```

## Příkazy
_(doplnit po založení projektu)_

## Konvence
- Kód, identifikátory a komentáře anglicky; dokumentace česky; UI česky a anglicky (i18n klíče od začátku).
- API kontrakt vzniká v OpenAPI (Zod schémata na serveru), klienty se generují, nepíšou ručně.
- Čas připomínky je floating (místní čas bez pásma), viz D-009.
- Commity: _(doplnit)_

## Testování
- Sync a opakování (recurrence) jsou netriviální logika, každá změna musí mít test.

## Nedělat
- Neukládat tajemství do repa (použij `.env`, který je v `.gitignore`). Patří sem klíče APNs/FCM a OIDC secret.
- Nepřipouštět nešifrované spojení klient–server (jen HTTPS/TLS, viz D-022).
- Nemazat tombstony před 30 dny ani přílohy mimo pravidla z D-015.
