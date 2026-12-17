# Proposal

## Why

The plugin's browser integration—iframe handshakes, SDK messaging, native panel synchronization, save/dirty reporting, and theme updates—is currently verified only by Vitest/jsdom unit tests and manual checks against the deployed Exo shell. There is no browser end-to-end suite and no standalone test workflow, so cross-frame and UI regressions can reach `main` unnoticed.

## What Changes

- Add a test-only fake Exo host harness that speaks the vendored SDK shell protocol, loads the real built plugin pages in iframes, provides an in-memory workspace, and exposes test-only controls for opening editors/panels, saving, reporting dirty state, switching active editors, and changing themes.
- Add a small Playwright Chromium suite covering non-WebGPU UX smoke flows against the built plugin: plugin registration and handshake, opening a checked-in fixture material project, graph editing with dirty/save flow, validation display, panel rendering and live synchronization, export panel and unsupported-WebGPU messaging, and shell theme updates.
- Add a checked-in fixture workspace, Playwright configuration, and `@playwright/test` dev dependency with a separate root `e2e` script. Existing Vitest tests, `scripts/factory/checks.sh`, and production code stay unchanged.
- Add a dedicated `.github/workflows/e2e.yml` workflow that builds and serves the plugin locally and runs the Playwright suite on pull requests, skipping `factory/spec/issue-*` and `factory/archive/issue-*` branches and pull requests labeled `skip-e2e` at the job level so the required check resolves without running.
- Leave enabling the required branch-protection check and creating the `skip-e2e` label as human repository-admin steps.

## Capabilities

### New Capabilities

- `e2e-testing`: Test-only fake Exo host harness, Playwright smoke coverage of non-WebGPU UX flows, and pre-merge CI gating for the E2E suite.

### Modified Capabilities

None. Production `material-editor` behavior, schema, manifest, SDK, and rendering requirements are unchanged.

## Impact

- New test infrastructure under `e2e/` (harness host page/scripts, Playwright specs, fixture workspace) and a root `playwright.config.ts`.
- Root `package.json` adds `@playwright/test` as a dev dependency and an `e2e` script; `package-lock.json` is updated by installing it.
- New `.github/workflows/e2e.yml`. The factory's deterministic scope guard currently forbids factory builders from editing `.github/`, so this workflow file must be landed by a human or the guard must be updated by a human; `scripts/factory/checks.sh` is not modified.
- No application code, existing tests, `sdk/`, plugin manifest/permissions, or main specs are changed. No production test hooks are added.

## Non-Goals

- Asserting real WebGPU map generation, PBR sphere rendering, or successful exported map/`metadata.json` bytes in E2E; those remain covered by existing Vitest suites.
- Driving the deployed Exo shell website, external network assets, or browser file-system picker permissions.
- Adding a post-merge E2E run on `main`, replacing Vitest, changing the deterministic factory gate, or adding a non-WebGPU rendering fallback.
- Adding E2E to `scripts/factory/checks.sh` or changing factory workflow automation files other than the new E2E workflow.
