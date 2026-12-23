# AGENTS.md

Pravidla pro AI agenty i lidi pracující v tomto repozitáři. Stav projektu je v `CLAUDE.md`, účel v `docs/PROJECT.md`, architektura v `docs/DESIGN.md`.

## Přehled
remio – aplikace na úkoly a připomínky ve stylu Apple Reminders. Server (API + administrace) v TypeScriptu, offline-first nativní klienty (Swift, Kotlin). Server a web jsou hotové a nasazené, Android klient je funkční, Apple klient začal (přihlášení), Windows a Linux zatím ne.

## Struktura repa
Klienty jsou ve vlastních repech `lufigo/remio-apple`, `lufigo/remio-android` a `lufigo/remio-win` (zatím návrh, D-117), Rust jádra v `lufigo/remio-core` (D-110). Klon: `git clone --recurse-submodules`, posun jádra `git -C remio-core pull` a commit nového ukazatele.
```
server/    – API (Fastify), sync, auth, Postgres migrace (Drizzle)
web/       – webový klient a administrace
api/       – OpenAPI spec (zdroj pravdy) a generované klienty
remio-core/ – submodule lufigo/remio-core: cal-core, yrs-bridge, vectors/ (D-110)
docs/      – projektová dokumentace
ops/       – zálohy, obnova, Caddy
design/    – export návrhu
site/      – prezentační web na GitHub Pages (D-085)
.github/   – release workflow (image na ghcr.io) a Dependabot
```

## Příkazy
Vše běží v dockeru, lokální Node ani pnpm není potřeba.
- `cp .env.example .env` (jednou), pak `docker compose up -d --build` – server na `127.0.0.1:3000`, migrace se spustí při startu
- `curl localhost:3000/health`
- Testy a kontroly (server i web): `docker run --rm -v "$PWD":/app -w /app node:22-alpine sh -c 'corepack enable && pnpm install --frozen-lockfile && pnpm -r typecheck && pnpm --filter @remio/web check && pnpm -r test'`
- Integrační testy auth potřebují Postgres: `docker compose up -d postgres`, jednou `docker compose exec postgres psql -U remio -c 'create database remio_test'`, pak do příkazu výše přidej `--network remio_default -e TEST_DATABASE_URL=postgres://remio:<heslo>@postgres:5432/remio_test` (bez proměnné se přeskočí)
- Rychlé testy jen serveru (sekundy místo minut): `node_modules` kontejneru jsou v pojmenovaných svazcích, takže se neperou s macovou instalací, úložiště pnpm se drží mezi běhy a `CI=true` zabrání otázce pnpm, která jinak bez terminálu visí navždy: `docker run --rm -v "$PWD":/app -v remio-nm-root:/app/node_modules -v remio-nm-server:/app/server/node_modules -v remio-nm-web:/app/web/node_modules -v remio-pnpm-store:/pnpm-store -e CI=true -e npm_config_store_dir=/pnpm-store -w /app --network remio_default -e TEST_DATABASE_URL=postgres://remio:<heslo>@postgres:5432/remio_test node:22-alpine sh -c 'corepack enable && pnpm install --frozen-lockfile --filter @remio/server... && pnpm --filter @remio/server typecheck && cd server && pnpm exec vitest run [test/soubor.test.ts]'`. Bez cesty k souboru běží všechny testy serveru (asi 50 s), s cestou jen vybrané. Stejné svazky použij i v příkazu výše.
- Web (`web/`, Svelte 5 + Vite, D-041) se staví v Docker image (`pnpm --filter @remio/web build`) a servíruje ho server z `WEB_DIR`; statická administrace je v `web/public/admin`. Dev: `pnpm --filter @remio/web exec vite` s proxy na server na :3000. Kalendář potřebuje WASM z `remio-core/cal-core/tools/build-wasm.sh` (`remio-core/cal-core/pkg/web`, alias `@cal-core/web` ve `vite.config.ts`), bez něj neprojde `check`, testy ani build; image si ho staví sám
- Zálohy: `./ops/backup.sh`, obnova `./ops/restore.sh <db> <data> --yes`, TLS `docker compose --profile tls up -d`; vše v `docs/OPERATIONS.md`
- Vydání serveru: tag `vX.Y.Z` nebo `vX.Y.Z-beta.N` (D-109, D-110) spustí `release.yml` (testy, schválení v environmentu `release`, image amd64 a arm64 do ghcr.io, koncept GitHub Release `remio server X`). Android vychází z `lufigo/remio-android` (tag `vX.Y.Z`), Mac z `lufigo/remio-apple` (tag `mac-vX.Y.Z`). Tag vytvářej jen po výslovném souhlasu majitele. Na serveru `docker compose pull && docker compose up -d`, viz `docs/OPERATIONS.md`
- Prezentační web (`site/`, D-085): `python3 site/build.py --test`, náhled `python3 site/build.py /tmp/site && python3 -m http.server -d /tmp/site`. Nasazuje `pages.yml` na GitHub Pages
- Uživatelská dokumentace (`docs-pages/`, Starlight, česky): `docker run --rm -v "$PWD/docs-pages":/app -w /app node:22-alpine sh -c 'npm ci && npm run build'`, výstup v `docs-pages/dist`, na Pages pod `/remio/docs/` (stejný `pages.yml`). Vyhledávání (Pagefind) funguje jen v buildu, ne v `astro dev`
- Kalendář (`remio-core/cal-core/`, D-098): `cd remio-core/cal-core && cargo test --locked` (Rust z `rustup`, na Macu `export PATH="/opt/homebrew/opt/rustup/bin:$HOME/.cargo/bin:$PATH"`), WASM pro server `remio-core/cal-core/tools/build-wasm.sh` (jednou `cargo install wasm-bindgen-cli --version 0.2.130 --locked`). Bez `remio-core/cal-core/pkg/node` server kalendář nenačte a jeho testy selžou, takže WASM postav před testy serveru.
- Nová migrace po změně `server/src/db/schema.ts`: stejný kontejner s `pnpm --filter @remio/server db:generate`

## Konvence
- Kód, identifikátory a komentáře anglicky; dokumentace česky; UI česky a anglicky (i18n klíče od začátku).
- API kontrakt vzniká v OpenAPI (Zod schémata na serveru), klienty se generují, nepíšou ručně.
- Čas připomínky je floating (místní čas bez pásma), viz D-009.
- Web: ikony jen z Tabler Icons (D-046), žádné emoji. Velikosti písma i rozestupy v `rem`. Třídy komponent nesmí kolidovat s globálními z `app.css` (např. `.menu`). Smazání jde do koše a nabízí Vrátit, potvrzení jen u nevratných akcí.
- Commity: _(doplnit)_

## Apple
V repu `lufigo/remio-apple`, cesty níže jsou z doby monorepa: `apple/` je tam kořen, `yrs-bridge/` a `cal-core/` jsou v `remio-core/`.
- Projekt `apple/Remio.xcodeproj` (synchronizované složky, D-066), logika v lokálním balíčku `apple/RemioCore`. Po checkoutu a po každé změně `yrs-bridge/` nebo `cal-core/` nejdřív `apple/Tools/build-rust.sh` (Rust z `rustup`, asi 6 minut): sestaví jednu statickou knihovnu `RemioCore/Frameworks/RemioFFI.xcframework` z crate `apple/RustFFI` (znovu exportuje most i jádro kalendáře, protože dvě statické knihovny z Rustu nesou každá vlastní std a linker Macu odmítne zdvojené symboly) a Swift vazby `RemioCore/Sources/YrsBridge/` a `Sources/CalCore/`, vše mimo git; bez nich se balíček ani aplikace nesestaví (D-076, D-098). `build-yrs.sh` a `build-cal-core.sh` ho jen spustí. `apple/RustFFI/Cargo.lock` drží stejné verze jako zámky obou crate. Testy bez simulátoru: `cd apple/RemioCore && swift test`. Build: `xcodebuild -project apple/Remio.xcodeproj -scheme Remio -destination 'generic/platform=iOS Simulator' build`.
- Texty UI v `apple/Remio/Localizable.xcstrings` (zdroj angličtina, překlad čeština), nový klíč vždy s českým překladem.
- HTTP jen pro `localhost` v Debug buildu, jinak HTTPS (D-022). Tokeny jen v Keychainu.

- Mac (D-081, D-082): stejný target, build `xcodebuild -project apple/Remio.xcodeproj -scheme Remio -destination 'platform=macOS' build`. Spuštění na tomto Macu bez profilu: stejný příkaz s `CODE_SIGN_STYLE=Manual CODE_SIGN_IDENTITY="Apple Development"` a `CODE_SIGN_ENTITLEMENTS` bez APNs (jen sandbox, síť a soubory); podpis certifikátem, ne `-`, jinak se Keychain po každém buildu znovu ptá na přístup. Vydání pro GitHub jen tagem `mac-vX.Y.Z` (Sparkle jen v targetu `Remio-DMG`, build bez podpisu: `xcodebuild -project apple/Remio.xcodeproj -scheme Remio-DMG -destination 'generic/platform=macOS' build CODE_SIGNING_ALLOWED=NO SPARKLE_PUBLIC_KEY=x`, D-088), Mac App Store ručně z Xcode (target `Remio`, bez Sparkle). Změna `apple/Tools/build-rust.sh` vyžaduje jeho spuštění, Release archiv Macu je universal. Tag jen po výslovném souhlasu majitele.

## Android
V repu `lufigo/remio-android`, cesty níže jsou z doby monorepa: `remio-android/` je tam kořen, Rust jádra jsou v `remio-core/`. Vydání tagem `vX.Y.Z` v tom repu (D-110).
- Build lokálně přes JBR z Android Studia (Docker image s Android SDK zatím není): `cd remio-android && JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" ./gradlew :core:testDebugUnitTest :app:assembleDebug`. SDK cestu drží `local.properties` (v `.gitignore`).
- Před každým APK předaným majiteli zvyš `local` verzi v `remio-android/app/build.gradle.kts` (poslední číslo o 1), `versionCode` se z ní počítá.
- Kalendář staví stejně `cal-core/` (D-098, úlohy `calcore*` v modulu `core`, vazby v balíčku `uniffi.cal_core`); test `CalCoreTest` pouští sdílené vektory z `cal-core/tests/vectors`.
- Poznámky potřebují Rust (most `yrs-bridge/` v kořeni repa je sdílený s Apple, D-076; verze v `yrs-bridge/rust-toolchain.toml`, cíle `aarch64-linux-android` a `x86_64-linux-android`), `cargo-ndk` 4.1.2 a NDK 27.2.12479018; Gradle spouští `cargo` s `--locked`. Změna `Cargo.lock` nebo verze Rustu jen záměrně. Ve vydání se nativní knihovna staví před dekódováním keystoru.
- Id z textu poznámky (příloha, odkaz na poznámku) nikdy nevkládej do cesty bez kontroly, `NotesApi.raw` pouští jen `[A-Za-z0-9/_-]` a `UUID_FORMAT` je pro názvy souborů.
- Vydání Androidu: tag `vX.Y.Z` společně se serverem, nebo `android-vX.Y.Z` jen aplikace (D-051), secrets jsou v environmentu `release`, postup v `docs/ANDROID.md`. Tag vytvářej jen po výslovném souhlasu majitele.
- `core` je sync, síť a Room (testy na JVM, `MemStore` + `FakeApi`), `app` je Hilt, AppAuth a Compose. Přihlášení vyžaduje v PocketID povolený redirect `cz.remio.app:/oauth`.
- Staví se podle skillu claude-android-ninja (https://github.com/Drjacky/claude-android-ninja, D-047). Rozhodnutí remio mají přednost před skillem. Po změně modulů, DI, navigace, Room schématu nebo verzí AGP/Kotlin/KSP: `./gradlew help` a `:app:assembleDebug`.

## Testování
- Sync a opakování (recurrence) jsou netriviální logika, každá změna musí mít test.

## Nedělat
- Nevytvářet tag `v*`, `server-v*`, `android-v*` ani `mac-v*` ani nespouštět release build bez výslovného souhlasu majitele (D-044).
- GitHub Actions přidávat jen připnuté na celý commit SHA, nepoužívat `pull_request_target` s kódem z PR, nedávat do workflow širší oprávnění než nutné (D-045).
- Nezvyšovat major verzi Node v Dockerfile bez úpravy instalace pnpm (`node:26` nemá corepack).
- Neukládat tajemství do repa (použij `.env`, který je v `.gitignore`). Patří sem klíče APNs/FCM a OIDC secret.
- Nepřipouštět nešifrované spojení klient–server (jen HTTPS/TLS, viz D-022).
- Nemazat tombstony před 30 dny ani přílohy mimo pravidla z D-015.
