# Exo Material E2E tests

This directory contains a test-only fake Exo shell harness and a small Playwright Chromium suite. It exercises the real built plugin pages across cross-origin iframe boundaries using the vendored `@exo/plugin-sdk` protocol. No production plugin code exposes test hooks, and `sdk/`, the plugin manifest, and protocol behavior remain unchanged.

## Harness boundary

- `e2e/harness/index.html` and `e2e/harness/main.ts` serve the fake host page on `http://127.0.0.1:4173` through the Vite config in `e2e/harness/vite.config.mts`.
- `e2e/harness/fakeShell.ts` owns the fake shell state: iframe sessions, SDK `shell/init` handshakes, registration (`plugin/register`, `plugin/register-complete`, `shell/register-ack`), in-memory workspace operations, save/dirty handling, panel/view lifecycle, subscriptions, local-event relay, `editor/active`, and `theme/changed` events.
- `e2e/harness/workspace.ts` implements the deterministic in-memory workspace seeded from the checked-in fixtures.
- `e2e/server.mjs` serves the built plugin pages under `/exo-material/` on the second local origin `http://127.0.0.1:4174` with content types and 404 handling. Missing assets are not rewritten to HTML.
- The fake host exposes test-only controls on `window.__exoHarness` (`reset`, `connectRegistration`, `openEditor`, `closeEditor`, `showPanel`, `hidePanel`, `setActiveEditor`, `requestSave`, `failNextSave`, `setTheme`, `fileChanged`, `queueFileSelection`, `readFile`, `getState`). Playwright calls these through `page.evaluate`; production pages never import them.
- `playwright.config.ts` builds one Chromium project, uses `testDir: 'e2e/tests'`, and starts both local servers through `webServer`. Specs use `*.spec.ts` so plugin Vitest never collects them.

## Fixtures

`e2e/fixtures/workspace/` holds checked-in schema v1 material projects imported into the harness with Vite `?raw` imports:

- `e2e/fixtures/workspace/valid.material.json` is seeded at `/valid.material.json`. It has a Noise generator feeding a Color Ramp, the ramp connected to Material Output `baseColor`, and Noise connected to Material Output `roughness`.
- `e2e/fixtures/workspace/invalid.material.json` is seeded at `/invalid.material.json`. It leaves the required Material Output `baseColor` input unconnected so validation and the editor-edit recovery flow can be exercised.

Tests start from a fresh harness page, using only these local fixtures and local servers with no credentials, external network access, or GPU adapter requirement. Unsupported-WebGPU tests install a Playwright init script that makes `navigator.gpu` unavailable before plugin frames load.

## Running locally

Install dependencies and the Chromium browser once, then run the root E2E script:

```bash
npm ci
npx playwright install chromium
npm run e2e
```

`npm run e2e` (defined in `package.json`) builds the plugin with `npm run build --workspace plugin` and then runs `playwright test`. On Linux machines that need system browser libraries, use `npx playwright install --with-deps chromium` instead. Individual specs can be run with `npx playwright test e2e/tests/registration.spec.ts` after a plugin build (the Playwright `webServer` array starts the harness and plugin servers for you).

The deterministic factory checks in `scripts/factory/checks.sh` are intentionally unchanged: they still run only `npm test`, `npm run lint`, `npm run typecheck`, and `npm run build`, and do not install browsers or run E2E.

## CI PR gating and skips

The dedicated pull-request workflow is human-landed under `.github/workflows/` (factory builders cannot modify `.github/`). Its `Playwright E2E` job runs on `pull_request` events `opened`, `synchronize`, `reopened`, `ready_for_review`, `labeled`, and `unlabeled`, installs Chromium, and runs `npm run e2e`.

The job-level condition skips Playwright without leaving a pending required check when:

- the pull request head branch starts with `factory/impl/issue-` and the event actor is `github-actions[bot]` — the factory build loop runs `scripts/factory/e2e.sh` automatically after deterministic checks pass on a conflict-free branch, retries implementation on failure, publishes the `Playwright E2E` status only after E2E passes, and removes the parked bot-triggered workflow run; human updates to factory branches still run this workflow; or
- the pull request carries the `skip-e2e` label.

Because the skip is a job-level `if`, GitHub reports the required `Playwright E2E` check as successful/skipped rather than pending. Adding or removing `skip-e2e` triggers the `labeled`/`unlabeled` pull request events so the check is re-evaluated. Creating the `skip-e2e` label and requiring the `Playwright E2E` job in branch protection are repository-admin follow-ups.
