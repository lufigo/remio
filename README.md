<div align="center">

<img src="site/favicon.svg" width="72" height="72" alt="">

# remio

**Tasks, reminders, notes and a calendar. On your own server.**

remio is an Apple Reminders–style productivity app you host yourself. Native apps for Android, iPhone, iPad and Mac
and a web app work offline, sync across all your devices, and keep your data on a server you control.

[Website](https://lufigo.github.io/remio/) ·
[Documentation](https://lufigo.github.io/remio/docs/en/) ·
[Google Play](https://play.google.com/store/apps/details?id=cz.remio.app) ·
[Releases](https://github.com/lufigo/remio/releases)

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)
[![Server release](https://img.shields.io/github/v/release/lufigo/remio?label=server)](https://github.com/lufigo/remio/releases)
[![Android release](https://img.shields.io/github/v/release/lufigo/remio-android?label=android)](https://github.com/lufigo/remio-android/releases)
[![Image](https://img.shields.io/badge/image-ghcr.io%2Flufigo%2Fremio-2496ed)](https://github.com/lufigo/remio/pkgs/container/remio)

<img src="site/shots/en/light/android-today.webp" height="420" alt="remio on Android: the Today list">&nbsp;
<img src="site/shots/en/light/web-note.webp" height="420" alt="remio on the web: a note">

</div>

## Features

**Tasks and reminders**
- Tasks with notes, date and time, repeats, early reminders, priority, flags, subtasks, tags and attachments.
- Lists, shared with other people, with task assignment; smart lists Today, Scheduled, All, Urgent and Completed.
- Smart input in natural language: "Call dentist tomorrow at 5pm every 2 weeks".
- Reminders scheduled on the device, so they fire offline too; urgent reminders ring like an alarm.
- Trash with real restore: deleted items stay recoverable for 30 days.

**Notes**
- Folders and collections, edited by several people at the same time (Yjs), with live cursors.
- Properties, comments, version history, templates, backlinks and links to other notes.
- Turn any line into a task, share notes or whole collections, publish read-only links.
- Images and files, search across notes and tasks, Markdown import and export.

**Calendar** (beta)
- Events with repeats and time zones, shared calendars and attendees with email invitations (iMIP).
- Subscriptions by URL, public holidays, and calendars from other CalDAV servers.
- remio is itself a CalDAV server: use Apple Calendar, Thunderbird or DAVx⁵ with an app password.
- Free/busy and booking pages that let people outside remio book time with you.

**Your server**
- Offline-first sync by field (hybrid logical clocks, last write wins) with live updates over SSE.
- Local accounts with email and password, optional sign-in through any OIDC provider (PocketID, Authentik, Keycloak).
- Web administration: users, sign-up and invitations, devices, backups and export.
- English and Czech throughout.

## Apps

| Platform | Get it | Source |
|---|---|---|
| Web and administration | built into the server, open your server's address | this repository |
| Android (phones, tablets, foldables) | [Google Play](https://play.google.com/store/apps/details?id=cz.remio.app) or the APK from [Releases](https://github.com/lufigo/remio-android/releases/latest) | [remio-android](https://github.com/lufigo/remio-android) |
| iPhone and iPad | [App Store](https://apps.apple.com/app/remio-tasks-reminders/id6849639116) | [remio-apple](https://github.com/lufigo/remio-apple) |
| Mac | notarized DMG with automatic updates from [Releases](https://github.com/lufigo/remio-apple/releases); Mac App Store coming soon | [remio-apple](https://github.com/lufigo/remio-apple) |
| Windows | in active development | [remio-win](https://github.com/lufigo/remio-win) |
| Linux | planned | |

The apps from the stores are free. They need a running remio server: there is no hosted service and no default server.

## Repositories

remio is split into four repositories under [lufigo](https://github.com/lufigo):

| Repository | What it holds |
|---|---|
| [**remio**](https://github.com/lufigo/remio) (this one) | Server (API, sync, auth), web app and administration, OpenAPI spec, project and user documentation, website, operations scripts. Releases the Docker image. |
| [**remio-core**](https://github.com/lufigo/remio-core) | Rust cores shared by everything: `cal-core` (recurrence, time zones, iCalendar; WebAssembly for the server and web, UniFFI for the apps), `yrs-bridge` (Yjs for notes) and test vectors every implementation must pass. Included in the other repositories as the `remio-core/` submodule. |
| [**remio-android**](https://github.com/lufigo/remio-android) | Android app in Kotlin and Jetpack Compose. Releases the signed APK and AAB. |
| [**remio-apple**](https://github.com/lufigo/remio-apple) | iPhone, iPad and Mac app in SwiftUI, one project. Releases the Mac DMG; iOS and the Mac App Store ship from Xcode. |

## Self-hosting

You need a Linux machine with Docker, a domain pointing to it and HTTPS. Images are published for amd64 and arm64.

```bash
git clone https://github.com/lufigo/remio.git
cd remio
cp .env.example .env    # set POSTGRES_PASSWORD, PUBLIC_URL, TOKEN_SIGNING_KEY, SITE_ADDRESS and TRUST_PROXY
docker compose pull
docker compose --profile tls up -d    # remio, PostgreSQL and Caddy with Let's Encrypt
```

Open your server's address and create an account. **The first account becomes the administrator.** Then install an
app and sign in with the server address, email and password.

Already running a reverse proxy? Leave out the `tls` profile, set `REMIO_BIND` and `TRUST_PROXY`, and let the proxy
handle TLS. remio only works over HTTPS.

The [installation guide](https://lufigo.github.io/remio/docs/en/install/requirements/) covers requirements, HTTPS,
OIDC, email, push notifications, backups and updates.

### Push notifications

Apps from the App Store and Google Play only receive push through the publisher's keys, so a self-hosted server sends
push through a relay. The relay gets a "sync now" signal and never sees tasks, notes or names; the app then fetches
the data from your server. Android without Google Play services can use UnifiedPush (for example ntfy) instead. See
[Push notifications](https://lufigo.github.io/remio/docs/en/config/push/).

## Development

```bash
git clone --recurse-submodules https://github.com/lufigo/remio.git
cd remio
cp .env.example .env
docker compose up -d --build    # server on 127.0.0.1:3000, migrations run at start
curl localhost:3000/health
```

Everything runs in Docker, no local Node or pnpm needed. The calendar needs the WebAssembly build of `cal-core`
before the tests (`remio-core/cal-core/tools/build-wasm.sh`, Rust from rustup); the Docker image builds it itself.

```bash
docker run --rm -v "$PWD":/app -w /app node:22-alpine sh -c \
  'corepack enable && pnpm install --frozen-lockfile && pnpm -r typecheck && pnpm --filter @remio/web check && pnpm -r test'
```

| Path | Contents |
|---|---|
| `server/` | API (Fastify), sync, auth, CalDAV, PostgreSQL migrations (Drizzle) |
| `web/` | web app and administration (Svelte 5, Vite) |
| `api/` | OpenAPI specification, the contract for every client |
| `remio-core/` | submodule [lufigo/remio-core](https://github.com/lufigo/remio-core) |
| `docs/` | project documentation and decisions (Czech) |
| `docs-pages/` | user documentation (Starlight, English and Czech) |
| `site/` | website on GitHub Pages |
| `ops/` | backup, restore and Caddy |

To move `remio-core` to a newer commit: `git -C remio-core pull`, then commit the new pointer. Dependabot proposes
this weekly.

**Stack:** TypeScript, Fastify, Drizzle and PostgreSQL on the server; Svelte 5 on the web; Rust for the shared cores;
Kotlin and Compose on Android; SwiftUI with GRDB on Apple platforms.

## Documentation

- **Users and administrators:** [lufigo.github.io/remio/docs](https://lufigo.github.io/remio/docs/en/) (English and Czech).
- **Contributors** (in Czech): [architecture](docs/DESIGN.md), [sync](docs/SYNC.md), [data model](docs/DATA-MODEL.md),
  [server](docs/SERVER.md), [notes](docs/NOTES.md), [operations](docs/OPERATIONS.md), [decisions](docs/decisions.md),
  and the repository rules in [AGENTS.md](AGENTS.md).
- **API:** [api/openapi.yaml](api/openapi.yaml).

## Contributing

Bug reports and ideas are welcome in [Issues](https://github.com/lufigo/remio/issues). Issues about one app belong in
its repository. Before larger changes, open an issue first: decisions are recorded in
[docs/decisions.md](docs/decisions.md), and sync and recurrence changes always need a test.

## License

remio is free software under the [GNU Affero General Public License v3.0](LICENSE) (`AGPL-3.0-only`), with an
[exception](LICENSE-EXCEPTION.md) that allows linking with Firebase, Google Play services and Apple's system frameworks.
You may use, change and share it; if you make a modified server or app available to others, you must offer them its
source code too. The privacy policy of the apps is in [PRIVACY.md](PRIVACY.md).
