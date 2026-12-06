<div align="center">
  <img src="assets/icon.png" alt="Mangux" width="72" height="72" />
  <h1>Mangux</h1>
  <p>
    <strong>Offline-first unified tracking, discovery, episode ratings, tier lists, and shareable profiles for movies, TV shows, anime, manga, manhwa, and manhua.</strong><br />
    <sub>Local SQLite-first experience with optional Supabase cloud sync and deep-linked public profiles.</sub>
  </p>

  <br />

  <p align="center">
    <a href="#technology-stack"><img src="https://img.shields.io/badge/Expo_SDK_55-0F172A?style=for-the-badge&logo=expo&logoColor=E2E8F0" alt="Expo SDK 55" height="24" /></a>&nbsp;<a href="#technology-stack"><img src="https://img.shields.io/badge/React_Native_0.83-0F172A?style=for-the-badge&logo=react&logoColor=38BDF8" alt="React Native 0.83" height="24" /></a>&nbsp;<a href="#technology-stack"><img src="https://img.shields.io/badge/TypeScript_5.8-0F172A?style=for-the-badge&logo=typescript&logoColor=60A5FA" alt="TypeScript 5.8 Strict" height="24" /></a>&nbsp;<a href="#architecture"><img src="https://img.shields.io/badge/Supabase-0F172A?style=for-the-badge&logo=supabase&logoColor=34D399" alt="Supabase" height="24" /></a>&nbsp;<a href="#architecture"><img src="https://img.shields.io/badge/SQLite_Offline--First-0F172A?style=for-the-badge&logo=sqlite&logoColor=38BDF8" alt="SQLite Offline-First" height="24" /></a>&nbsp;<a href="#license"><img src="https://img.shields.io/badge/GPL--3.0-0F172A?style=for-the-badge&logo=gnu&logoColor=F87171" alt="GPL-3.0 License" height="24" /></a>
  </p>

  <br />

  <p>
    <sub>
      <a href="#preview">Preview</a> &nbsp;·&nbsp;
      <a href="#android-builds">Android Builds</a> &nbsp;·&nbsp;
      <a href="#highlights">Features</a> &nbsp;·&nbsp;
      <a href="#technology-stack">Tech Stack</a> &nbsp;·&nbsp;
      <a href="#architecture">Architecture</a> &nbsp;·&nbsp;
      <a href="#setup-and-development">Setup</a> &nbsp;·&nbsp;
      <a href="#verification-and-testing">Tests</a> &nbsp;·&nbsp;
      <a href="#documentation">Docs</a>
    </sub>
  </p>
</div>

<br />

## Overview

**Mangux** brings viewing and reading habits across six media categories together inside a single **offline-first** Expo mobile application. Users can start tracking immediately without an account using an on-device **SQLite** database; when signing in with **Supabase**, local entries can be previewed before merging to the cloud, synchronized across devices, organized into custom **tier lists and reusable templates**, and shared via privacy-first public profiles.

The codebase is built around strict data privacy, provider license compliance, complete cross-account isolation, and deterministic progress and statistics rules.

---

## Preview

<p align="center">
  <img src="docs/screenshots/current/hero-showcase.webp" alt="Mangux Home, Discover, and Tier Editor showcase" width="100%" />
</p>

> [!NOTE]
> The gallery captures the live mobile web view with live catalog sources and locally created guest entries and tier lists. Phone frames are added for presentation; physical device validation is tracked separately.

<table>
  <tr>
    <td align="center" width="25%"><img src="docs/screenshots/current/01-home.webp" alt="Home" width="215" /><br /><strong>Home</strong><br /><sub>Featured titles &amp; discovery shelves</sub></td>
    <td align="center" width="25%"><img src="docs/screenshots/current/02-discover.webp" alt="Discover" width="215" /><br /><strong>Discover</strong><br /><sub>Category, genre &amp; sorting</sub></td>
    <td align="center" width="25%"><img src="docs/screenshots/current/03-search.webp" alt="Search" width="215" /><br /><strong>Search</strong><br /><sub>Title &amp; category search</sub></td>
    <td align="center" width="25%"><img src="docs/screenshots/current/04-detail.webp" alt="Media Detail" width="215" /><br /><strong>Media Detail</strong><br /><sub>Ratings, synopsis &amp; tracking</sub></td>
  </tr>
  <tr>
    <td align="center" width="25%"><img src="docs/screenshots/current/05-library.webp" alt="Library" width="215" /><br /><strong>Library</strong><br /><sub>Progress &amp; quick actions</sub></td>
    <td align="center" width="25%"><img src="docs/screenshots/current/09-tier-editor.webp" alt="Tier Lists" width="215" /><br /><strong>Tier Lists</strong><br /><sub>Customizable drag-and-drop tiers</sub></td>
    <td align="center" width="25%"><img src="docs/screenshots/current/06-profile.webp" alt="Profile" width="215" /><br /><strong>Profile</strong><br /><sub>Local summary &amp; sharing controls</sub></td>
    <td align="center" width="25%"><img src="docs/screenshots/current/08-statistics.webp" alt="Statistics" width="215" /><br /><strong>Statistics</strong><br /><sub>Watch time, goals &amp; activity log</sub></td>
  </tr>
</table>

<details>
  <summary><strong>Settings &amp; Accessibility</strong></summary>
  <br />
  <p align="center"><img src="docs/screenshots/current/07-settings.webp" alt="Theme, language, and accessibility settings" width="260" /></p>
  <p align="center"><sub>Light/dark/system themes, surface &amp; accent selectors, large typography, high contrast, and reduced motion.</sub></p>
</details>

All showcase images are stored as WebP. See [docs/design-review.md](docs/design-review.md) for compact-screen and large-font verification notes.

---

## Android Builds

Download the latest test-signed Android pre-release from [GitHub Releases (`v0.1.0-optimized.1`)](https://github.com/randombirdeveloper/mangux/releases/tag/v0.1.0-optimized.1).

`npm run build:android` builds production/remote releases using `.env` and process environment variables (requires JDK, Android SDK, and NDK). Builds fail fast if required client catalog or Supabase values are missing, and privileged server secrets are never embedded in the client bundle.

| Artifact | Purpose |
| --- | --- |
| [ARM64 APK](https://github.com/randombirdeveloper/mangux/releases/download/v0.1.0-optimized.1/mangux-v0.1.0-arm64-v8a-release.apk) | Most modern Android devices |
| [ARMv7 APK](https://github.com/randombirdeveloper/mangux/releases/download/v0.1.0-optimized.1/mangux-v0.1.0-armeabi-v7a-release.apk) | 32-bit ARM devices |
| [x86_64 APK](https://github.com/randombirdeveloper/mangux/releases/download/v0.1.0-optimized.1/mangux-v0.1.0-x86_64-release.apk) | x86_64 Android emulators and devices |
| [Universal APK](https://github.com/randombirdeveloper/mangux/releases/download/v0.1.0-optimized.1/mangux-v0.1.0-universal-release.apk) | Single package covering all supported ABIs |
| [AAB](https://github.com/randombirdeveloper/mangux/releases/download/v0.1.0-optimized.1/mangux-v0.1.0-release.aab) | Play Store bundle for per-device split generation |
| `SHA256SUMS.txt` / `manifest.json` | Integrity checksums and bundle size inventory |

Builds apply R8 code shrinking, resource shrinking, Hermes, JS/native library compression, and icon-set trimming. See [docs/android-release.md](docs/android-release.md) for ABI size benchmarks.

---

## Highlights

### Unified Discovery, Rich Detail &amp; Tracking Across 6 Media Types
- **Multi-provider live catalog:** Policy- and quota-guarded server adapters supporting **TMDB** (movies &amp; TV), **Kitsu** (`no-store`, anime &amp; manga family), and **MangaUpdates** (`no-store`, manga/manhwa/manhua).
- **Embedded &amp; external trailers:** In-app YouTube/Vimeo playback (`react-native-webview` / web `<iframe>` via `youtube-nocookie.com`), multi-trailer switcher, and one-tap **Open in YouTube** fallback.
- **Cast, voice actors &amp; characters:** Horizontal portrait `FlatList` cast rail with character names, TV episode counts, anime voice language badges (`JP`/`EN`), and a full cast view.
- **7-tier episode rating matrix:** Color-coded Season × Episode score grid (*Masterpiece 9.7+*, *Legendary 9.0–9.6*, *Great 8.0–8.9*, *Good 7.0–7.9*, *Average 6.0–6.9*, *Poor 5.0–5.9*, *Terrible &lt;5.0*), single-season compact grid, season averages, spoiler-guarded episode inspector, and automatic hiding when a source provides no scores.
- **Type-aware progress model:** Binary completion for movies; seasons, episodes, specials/OVAs, *mark up to here*, and spoiler-safe unit lists for TV/anime; chapters, volumes, fractional chapters (e.g. `12.5`), and unknown totals (`null`) for manga, manhwa, and manhua.
- **Rewatch runs &amp; undo:** Repeat runs (`run_id`) preserve history separately; undo reverses only the corresponding contribution.
- **Personal fields, tags &amp; manual entries:** Half-step `0–10` scoring (`0–100` internal scale), favorites, private notes, profile showcase pins, starter/custom collection tags (`local_entry_tags`), multi-select bulk updates, a local *"What should I watch next?"* picker, and custom manual additions for titles absent from external catalogs.
- **Large library performance &amp; verified release calendar:** `limit/offset` paginated queries, SQL-level counters, smart filters (`unfinished`, `stale`), shared TanStack Query caching, stale-response protection, and verified provider release calendars with optional reminders.
- **Cancellable search:** ~300 ms debounce, `AbortSignal` cancellation, category/query cursor keys, Turkish `I/İ/ı/i`-aware indexing, and offline local library search fallback.

### Offline-First Architecture &amp; Synchronization
- **Guest mode:** Full tracking and statistics on `expo-sqlite` (`mangux.db`) without an account or internet connection.
- **Previewed guest migration:** Signing in previews new entries, matches, and conflicts before merging; local device records are never deleted before server confirmation.
- **Account-scoped outbox &amp; conflict handling:** Local projections and outbound sync queues commit atomically in a single SQLite transaction; remote RPCs execute idempotently via `action_id` / `operation_id` and revision checks.
- **Strict account isolation:** Signing out or switching accounts clears query caches, in-flight requests, and scoped queues; *Remember Me* persists sessions in `expo-secure-store`, otherwise sessions live strictly in process memory.

### Tier Lists &amp; Reusable Templates
- **Flexible board editor:** Starts with `S/A/B/C/D` tiers and supports `1–20` customizable tiers (label, semantic color key, order) and `0–150` items per board.
- **UI-thread drag-and-drop &amp; accessibility:** Smooth `react-native-gesture-handler` + `Reanimated` dragging with edge auto-scroll, single-step undo, and full screen-reader/keyboard card menu parity.
- **Sharing &amp; template cloning:** Pre-publish preview, `private`/`public` toggles, `/t/<shareId>` and `/templates/<shareId>` deep links, content reporting, and author blocking.

### Shareable Profiles, Statistics &amp; Data Lifecycle
- **Privacy-first public profiles:** Profiles start private; users opt in with a unique `@handle`, up to 6 showcase titles, and up to 3 pinned tier boards.
- **Web SSR fallback &amp; deep links:** Read-only Edge HTML/JSON views (`/u/<handle>`, `/t/<shareId>`, `/templates/<shareId>`) with `no-store`/`noindex` headers and `.well-known` (`AASA` + `assetlinks.json`) manifests.
- **Advanced CSV import &amp; account lifecycle:** Interactive column mapping (`status`, `score`, `progress`, `privateNote`, `tags`), conflict preview with skip/update policies, account data export, and status-tracked account deletion.
- **Activity journal &amp; monthly goals:** Daily activity calendar excluding undone/deleted entries, monthly summaries, yearly reports, and optional monthly movie/episode/chapter goals.

### Theming, Localization &amp; Accessibility
- **Customizable appearance:** `dark`, `light`, and `system` modes; 4 surfaces (`black #0B0B0F`, `graphite #20232B`, `cloud #EEF3F8`, `light #FFFFFF`) and 4 accents (`red`, `blue`, `cyan`, `orange`).
- **Accessibility &amp; i18n:** High-contrast mode, large-font compatibility, reduced-motion instant transitions, screen-reader labels, and 13 fully validated **Turkish (`tr`)** and **English (`en`)** namespaces.

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Mobile &amp; Routing** | Expo SDK `55`, React Native `0.83.10`, React `19.2`, Expo Router `55`, Expo Dev Client, Expo Linking |
| **UI &amp; Animation** | Semantic theme tokens (WCAG-validated 7-tier score palette), headless UI primitives, Reanimated `4.2`, Gesture Handler `2.30`, Worklets `0.7`, WebView, Expo Image, Expo Haptics |
| **State &amp; Local Storage** | Zustand `5`, TanStack Query `5`, Expo SQLite `55` (schema `v5`), Expo SecureStore, AsyncStorage, NetInfo |
| **Type Safety &amp; Contracts** | TypeScript `5.8` (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), Zod `3.24`, generated Postgres Supabase types |
| **Localization (i18n)** | `i18next 24`, `react-i18next 15`, `expo-localization`, 13 typed TR/EN JSON namespaces with CI key &amp; interpolation checks |
| **Backend &amp; Edge** | Supabase Auth, Supabase Postgres (RLS, RPC, FTS + `pg_trgm`, 12 SQL migrations), Supabase Edge Functions (Deno): `catalog-api`, `catalog-worker`, `public-profile`, `public-tiers`, `account-lifecycle` |
| **Testing &amp; CI** | Jest `29` + `ts-jest` (40 files / 426 tests), pgTAP (`supabase test db`, 172 checks), Maestro E2E (9 flows), local performance benchmarks, ESLint `9`, GitHub Actions, EAS Build |

---

## Architecture

```mermaid
flowchart LR
  App["Expo App (iOS & Android)<br/>Expo Router · Zustand · TanStack Query"]
  SQLite[("Local SQLite<br/>Library · Tier Boards · Outbox")]
  Auth["Supabase Auth"]
  DB[("Supabase Postgres<br/>RLS · RPC · FTS / pg_trgm")]
  CatalogAPI["Edge: catalog-api"]
  CatalogWorker["Edge: catalog-worker"]
  PublicProfile["Edge: public-profile<br/>HTML/JSON + .well-known"]
  PublicTiers["Edge: public-tiers<br/>HTML/JSON + Moderation"]
  Lifecycle["Edge: account-lifecycle"]
  Providers["Permitted Provider APIs<br/>(Policy & Quota Guarded)"]
  Web["HTTPS Visitor<br/>/u/:handle · /t/:id · /templates/:id"]

  App <--> SQLite
  App --> Auth
  App <--> DB
  App --> CatalogAPI
  CatalogAPI --> DB
  CatalogWorker --> Providers
  CatalogWorker --> DB
  Web --> PublicProfile
  Web --> PublicTiers
  PublicProfile --> DB
  PublicTiers --> DB
  Lifecycle --> DB
```

### Layer Boundaries

```text
Expo Route (src/app) → Feature Screen → Use-Case Hook → Repository Interface → SQLite / Supabase Adapter
```

- Components never call external provider APIs or Supabase tables directly.
- All external payloads arrive as `unknown` and are validated through **Zod** schemas.

<details>
  <summary><strong>Project Structure</strong></summary>

```text
mangux/
├── src/
│   ├── app/                      # Expo Router routes ((tabs), media, auth, profile, tier-lists, u, t, templates)
│   ├── components/               # Shared UI (bottom-bar, head-bar, media-card, media-carousel, ui/)
│   ├── features/                 # Domain modules: auth, catalog, discover, library, profile, search, settings, stats, tier-lists
│   ├── i18n/locales/{tr,en}/     # 13 typed Turkish and English translation namespaces
│   ├── lib/                      # config, media, network, observability, query, storage, generated Supabase types
│   ├── theme/                    # Semantic color, surface, accent, and contrast tokens
│   └── __tests__/                # End-to-end acceptance and route parameter tests
├── supabase/
│   ├── functions/                # catalog-api, catalog-worker, public-profile, public-tiers, account-lifecycle, _shared
│   ├── migrations/               # 12 incremental Postgres schema, RLS, RPC, and tier-list migrations
│   └── tests/                    # pgTAP database RLS/RPC tests and Edge Function tests
├── .maestro/                     # 9 mobile E2E test flows (including large library and benchmarks)
├── docs/                         # Web scope, provider policy matrix, measurement protocol, release runbook, screenshots
├── scripts/                      # Code rules, i18n consistency, local benchmark, and asset scripts
└── assets/                       # App icon, adaptive icon, and splash assets
```

</details>

---

## Setup and Development

### Prerequisites
- **Node.js** `22+` and `npm`
- **Xcode** (iOS) or **Android Studio** (Android) for native device/emulator builds
- Optional **Supabase CLI** and **Docker** for local Postgres and Edge Function testing

### Quick Start

```bash
git clone https://github.com/randombirdeveloper/mangux.git
cd mangux
npm install
cp .env.example .env
npm start
```

The default configuration (`EXPO_PUBLIC_CATALOG_MODE=prototype`) runs immediately with a local prototype catalog and on-device SQLite — no external API keys or Supabase setup required.

```bash
npm run android      # Launch on Android emulator / device
npm run ios          # Launch on iOS simulator / device
npm run web          # Browser UI preview (in-memory session SQLite)
npm run screenshots  # Regenerate showcase gallery against localhost:8081
```

<details>
  <summary><strong>Environment Variables &amp; Optional Local Supabase</strong></summary>
  <br />

| Variable | Default | Description |
| --- | --- | --- |
| `EXPO_PUBLIC_APP_ENV` | `development` | Environment profile (`development`, `staging`, `production`) |
| `EXPO_PUBLIC_CATALOG_MODE` | `prototype` | Catalog mode (`prototype` or remote catalog API) |
| `EXPO_PUBLIC_TMDB_MODE` | `disabled` | TMDB provider toggle (disabled until license &amp; server key approval) |
| `EXPO_PUBLIC_APP_SCHEME` | `mangux-dev` | Deep-link URL scheme |
| `EXPO_PUBLIC_SUPABASE_URL` | *(empty)* | Supabase project URL |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | *(empty)* | Client-side Supabase publishable key |
| `EXPO_PUBLIC_CATALOG_API_URL` | *(empty)* | Catalog Edge API endpoint |
| `EXPO_PUBLIC_PUBLIC_PROFILE_BASE_URL` | `https://mangux.app` | Public profile, tier, and Universal/App Links domain |
| `EXPO_PUBLIC_ACCOUNT_DELETION_URL` | *(empty)* | Account deletion status / redirect URL |
| `EXPO_PUBLIC_TIER_SHARING_ENABLED` | `true` | Client-side tier sharing feature flag |
| `EXPO_PUBLIC_PUBLIC_TIERS_API_URL` | *(empty)* | Shared tier list / template Edge API endpoint |

```bash
supabase start       # Local Postgres, Auth, and Edge runtime
npm run db:test      # pgTAP RLS and RPC test suite (172 assertions)
npm run db:types     # Regenerate src/lib/supabase/database.types.ts
```

</details>

---

## Verification and Testing

Run all static gates and the full Jest suite in one command:

```bash
npm run verify
```

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | Strict TypeScript verification (`tsc --noEmit`) |
| `npm run typecheck:edge` | TypeScript verification for Supabase Edge Functions |
| `npm run lint` | ESLint 9 code quality audit |
| `npm run check:rules` | Architectural &amp; source rule verification (`scripts/check-code-rules.mjs`) |
| `npm run check:i18n` | TR/EN key, placeholder, and pluralization parity (`scripts/check-i18n.mjs`) |
| `npm test` | 40 Jest unit, integration, Edge, and acceptance suites — 426 tests |
| `node scripts/benchmark-performance.mjs` | Local SQLite/search/tier benchmark (1,500 entries, 5,000 units, 150×20 board) |
| `npm run export:web` | Metro web bundle verification (`dist/`) |
| `npm run db:test` | 2 pgTAP suites covering 172 RLS/RPC database assertions |

---

## Documentation

| Document | Contents |
| --- | --- |
| [plan.md](plan.md) | Product scope, screen contracts, tracking/statistics spec, tier lists, and release criteria |
| [architecture.md](architecture.md) | System architecture, Postgres &amp; SQLite schemas, cache budgets, RLS, and sync design |
| [road.md](road.md) | Milestone 0–5 and tier-list delivery status, exit evidence, and open dependencies |
| [research.md](research.md) | External catalog provider research and data-usage decisions |
| [docs/android-release.md](docs/android-release.md) | Per-ABI Android builds, size measurements, and verification notes |
| [docs/design-review.md](docs/design-review.md) | Design refinements and visual acceptance log |
| [docs/web-scope.md](docs/web-scope.md) | Public profile/tier web fallback surface, `.well-known` manifests, and Expo Web scope |
| [docs/provider-policy-matrix.md](docs/provider-policy-matrix.md) | Per-provider storage, image, indexing, attribution, and kill-switch policy matrix |
| [docs/measurement-protocol.md](docs/measurement-protocol.md) | Reference device, cold start, search latency, and frame-time measurement protocol |
| [docs/release-and-restore-runbook.md](docs/release-and-restore-runbook.md) | Release rollout, rollback, and backup restoration runbook |
| [.maestro/README.md](.maestro/README.md) | Running the 9 Maestro mobile E2E test flows |

---

## License

Licensed under the [GNU General Public License v3.0](LICENSE).
