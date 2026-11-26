# Mangux Maestro E2E Flows

End-to-end mobile acceptance flows aligned with [plan.md](../plan.md) using the app identifier `app.mangux.mobile` defined in [app.json](../app.json).

## Prerequisites

1. Install [Maestro CLI](https://maestro.mobile.dev/getting-started/installing-maestro).
2. Boot an Android emulator or iOS simulator.
3. Build and install an Expo dev client (`expo-dev-client`) or release build containing `app.mangux.mobile`:

   ```bash
   npx expo run:android
   # or
   npx expo run:ios
   ```

4. Ensure the device simulator language starts in English (`en`) when running `01`, `02`, `03`, and `04` (flow `03` tests switching to Turkish and back to English).

## Flows

| Flow | Scenario | Notes |
| --- | --- | --- |
| `01-guest-offline-tracking.yaml` | Browse prototype catalog, add to guest library, increment `+1`, relaunch and verify SQLite persistence | Runs fully offline against the local prototype catalog |
| `02-search-filter-cancel.yaml` | Rapid query + category/sort switching on Search and Discover, verifying Turkish diacritic search and cancellation | Runs offline against the local prototype catalog |
| `03-theme-language-accessibility.yaml` | Interface language TR/EN toggle, theme mode, dark/light surfaces, accent color, high contrast, reduce motion, and text scale | Restores interface language back to English at the end |
| `04-auth-and-guest-merge.yaml` | Guest manual entry creation, sign-in prompt, guest continuation, and post-sign-in guest merge modal preview/confirm | Requires a configured Supabase staging/dev test user |

## Running the suite

Run all flows:

```bash
maestro test .maestro/
```

Run a single flow:

```bash
maestro test .maestro/01-guest-offline-tracking.yaml
```

Run the auth & guest merge flow with explicit staging test credentials:

```bash
maestro test -e MAESTRO_TEST_EMAIL="your-test-user@example.com" -e MAESTRO_TEST_PASSWORD="your-password" .maestro/04-auth-and-guest-merge.yaml
```
