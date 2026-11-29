# Mangux Maestro E2E Flows

End-to-end mobile acceptance flows aligned with [plan.md](../plan.md). All flows parameterize `appId: ${APP_ID}` so the same suite targets both staging and production builds without editing YAML files.

## Prerequisites

1. Install [Maestro CLI](https://maestro.mobile.dev/getting-started/installing-maestro).
2. Boot an Android emulator or iOS simulator.
3. Build and install an Expo dev client (`expo-dev-client`), staging preview build, or release build:

   ```bash
   npx expo run:android
   # or
   npx expo run:ios
   ```

4. Ensure the device simulator language starts in English (`en`) when running the suite (`03` tests switching to Turkish and back to English).

## App Identifiers (`APP_ID`)

| Environment | `APP_ID` value | Source |
| --- | --- | --- |
| Development / Production | `app.mangux.mobile` | [app.json](../app.json) (`ios.bundleIdentifier` / `android.package`) |
| Staging (custom build) | Set to your staging bundle/package identifier (e.g. `app.mangux.mobile.staging`) | [eas.json](../eas.json) `preview` profile |

## Flows

| Flow | Scenario | Notes |
| --- | --- | --- |
| `01-guest-offline-tracking.yaml` | Browse prototype catalog, add to guest library, increment `+1`, relaunch and verify SQLite persistence | Runs fully offline against the local prototype catalog |
| `02-search-filter-cancel.yaml` | Rapid query + category/sort switching on Search and Discover, verifying Turkish diacritic search and cancellation | Runs offline against the local prototype catalog |
| `03-theme-language-accessibility.yaml` | Interface language TR/EN toggle, theme mode, dark/light surfaces, accent color, high contrast, reduce motion, and text scale | Restores interface language back to English at the end |
| `04-auth-and-guest-merge.yaml` | Guest manual entry creation, sign-in prompt, guest continuation, and post-sign-in guest merge modal preview/confirm | Requires a configured Supabase staging/dev test user |
| `05-continue-watching-and-history.yaml` | Continue tracking shelf visibility, quick progress tracking, tracking editor access, and SQLite cold-relaunch persistence | Runs offline against the local prototype catalog |
| `06-sync-conflict-and-account-lifecycle.yaml` | Voluntary beta telemetry opt-in, JSON export readiness & share button, deletion status lookup, sign-in, and sign-out cleanup | Requires staging test credentials for authenticated sign-in/out steps |
| `09-design-accessibility.yaml` | Extra large text, light/high contrast, manual form validation, save with keyboard open, progress undo, and nested delete confirmation | Uses a private guest movie. Run on Android and iOS; browser viewport checks do not prove native keyboard or screen reader behavior. |

## Running the suite

Run all flows against the default/production app identifier:

```bash
maestro test -e APP_ID=app.mangux.mobile .maestro/
```

Run against a staging build:

```bash
maestro test -e APP_ID=app.mangux.mobile.staging -e MAESTRO_TEST_EMAIL="your-staging-user@example.com" -e MAESTRO_TEST_PASSWORD="your-password" .maestro/
```

Run a single flow:

```bash
maestro test -e APP_ID=app.mangux.mobile .maestro/05-continue-watching-and-history.yaml
```
