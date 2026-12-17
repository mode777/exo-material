# Design

## Context

See `proposal.md` for motivation and `specs/e2e-testing/spec.md` for required behavior.

The plugin builds three Vite entries into `plugin/dist`: `plugin.html` (controller/register mode), `editor.html`, and `panel.html`, all served under the `/exo-material/` base. Each page connects with `connectBrowserPlugin()`, which reads `exo-host`, `exo-mode`, and `exo-session` from the iframe URL fragment, sends `plugin/ready`, and waits for `shell/init`. The SDK message gate only accepts messages from the parent window with the exact `exo-host` origin. Editor pages read/save workspace files and report dirty state through SDK messages; the panel uses SDK local-event topics (`local/material-state`, `local/material-state-request`, `local/material-command`) plus `editor/active`, `plugin/request-panel`, and `theme/changed`.

Existing verification is Vitest/jsdom unit tests plus README manual checks against the deployed Exo shell. `scripts/factory/checks.sh` runs only `npm test`, `npm run lint`, `npm run typecheck`, and `npm run build`. `deploy.yml` deploys on pushes to `main` only. No standalone browser test workflow exists.

Important factory constraint: `scripts/factory/check_scope.py` rejects any `.github/` modification by the builder role. The issue explicitly requests a GitHub Actions E2E workflow, so the workflow file and branch-protection/label setup must be landed by a human (or the guard updated by a human) rather than by the AI builder PR. `scripts/factory/checks.sh` remains unchanged.

## Goals / Non-Goals

**Goals:**

- Exercise real built plugin pages across iframe boundaries using only the documented Exo SDK protocol, with a test-only fake shell host.
- Keep the harness entirely in test code with an explicit control/inspection surface for Playwright, plus deterministic in-memory workspace state.
- Run Chromium only against locally served assets and checked-in fixtures, with no credential, network, live-shell, or GPU requirement.
- Add a PR-level required check that skips spec/archive branches and `skip-e2e` PRs without leaving the required check pending.

**Non-Goals:**

- Emulating WebGPU, asserting generated map pixels, or running WebGPU-dependent export success in the browser.
- Testing the deployed `mode777.github.io/exo-editor` shell, browser file-system workspace access, or real browser picker permissions.
- Adding production test hooks, changing SDK/manifest/protocol behavior, replacing Vitest, or adding E2E to `scripts/factory/checks.sh`.
- Running E2E on `main` after merge.

## Decisions

### Fake Exo host served as a separate test origin with real plugin frames

- Create `e2e/harness/` as a small Vite-served TypeScript host page (no build output required for local runs) and `e2e/server.mjs` as a minimal Node static server for `plugin/dist` mounted at `/exo-material/` on a second local port.
- Harness origin: `http://127.0.0.1:4173`; plugin origin: `http://127.0.0.1:4174`. Iframes load `http://127.0.0.1:4174/exo-material/{plugin|editor|panel}.html#exo-host=http%3A%2F%2F127.0.0.1%3A4173&exo-mode=<mode>&exo-session=<session>`.
- Using a separate origin mirrors the real shell/plugin boundary and exercises the SDK gate's source and origin checks rather than bypassing them. Same-origin hosting was considered but weakens origin fidelity; mocking plugin internals or bypassing iframes was rejected because it would not test the real shell integration.
- The harness uses `buildEnvelope`/`isEnvelope` and protocol types from the vendored `@exo/plugin-sdk` where useful, but implements the shell side of documented messages itself. It never modifies `sdk/`.
- `plugin/dist` is built before the suite (`npm run build --workspace plugin`) so E2E tests the production bundle, not a dev-only module graph.

Alternative considered: driving the deployed GitHub Pages shell. Rejected because it depends on external availability, shell UI changes, and browser workspace permissions, and cannot deterministically inject fixtures/events.

### In-memory fake shell state and explicit test API

The harness host owns a per-page `FakeShell` instance with:

- **Workspace:** an in-memory file map seeded from checked-in fixtures (text or binary content, monotonic opaque versions). It serves reads (`plugin/request-file` → `shell/file-content` or `shell/error`), writes (`plugin/write-file` → `shell/write-result`), directory creation (`plugin/mkdir` → `shell/mkdir-result`), stats (`plugin/stat` → `shell/stat-result`), and scripted file selections (`plugin/request-files` → `shell/files-selected`).
- **Session registry:** maps iframe windows/session ids to mode, instance id, file path, subscriptions, and frame state. `plugin/ready` receives a mode-appropriate `shell/init` with manifest permissions (`workspace:read`, `workspace:write`, `workspace:files`, `events:subscribe`), all editor/view capabilities enabled, limits, shell/plugin identity, workspace name, locale, settings, and current theme.
- **Registration:** handles `plugin/register` and `plugin/register-complete`, recording file editor and panel contributions and answering `shell/register-ack` with accepted arrays and no rejections.
- **Save/dirty lifecycle:** records `plugin/dirty`; a test-controlled save sends `shell/request-save`, waits for `plugin/save-content`, updates the workspace file and version, and replies `shell/save-result`. A failure hook can return `{ ok: false, code, message }` to exercise conflict/failure handling without inspecting editor buffers directly.
- **Views and events:** opens each editor iframe with a unique instance id; mounts/hides/shows the panel iframe in response to harness controls or `plugin/request-panel`; answers subscription requests with `shell/subscribed`; relays local `plugin/publish` messages as `shell/published` plus `shell/event` with `from` set to the publisher session; sends `theme/changed` and `editor/active` as `shell/event`. Opening a panel initializes it with the current `activeEditor` and `activeContentView` so the panel's startup and active-editor paths are covered.
- **Control API:** exposes `window.__exoHarness` with methods such as `reset()`, `connectRegistration()`, `openEditor(path, options)`, `closeEditor(instanceId)`, `showPanel()`, `hidePanel()`, `setActiveEditor(instanceId | null)`, `requestSave(instanceId)`, `failNextSave(code)`, `setTheme(theme)`, `fileChanged(...)`, `queueFileSelection(...)`, `readFile(path)`, and `getState()` (registrations, dirty flags, panel visibility, saved files, view/event log). Playwright calls these through `page.evaluate`; no production page imports or exposes them.

Alternative considered: putting test helpers in production modules. Rejected by scope; the harness already has full control through protocol messages.

### Checked-in fixtures and deterministic test data

- `e2e/fixtures/workspace/` holds raw fixture files imported by the harness with Vite `?raw` imports and seeded into the in-memory workspace. Fixtures include a valid schema v1 project (e.g. a Noise node connected to Material Output `baseColor`) and an invalid graph fixture (e.g. required Base Color input unconnected) plus a minimal material folder metadata fixture if needed for future extension.
- Tests never depend on the repository working tree at runtime beyond these fixtures. Each test starts from a fresh page/harness reset so workspace mutations and dirty/save state do not leak between tests.
- Fixture material content stays schema v1 and small; no generated maps or GPU uploads are required for the UX flows under test.

### Playwright configuration and browser behavior

- Add `@playwright/test` to root `devDependencies` and a root `e2e` script that builds the plugin and runs `playwright test`; the harness Vite server reuses the existing Vite dependency available in the workspace. Existing root scripts (`test`, `lint`, `typecheck`, `build`) remain unchanged.
- `playwright.config.ts` uses `testDir: 'e2e/tests'`, one Chromium project, headless by default, and a `webServer` array that starts the harness dev server and the plugin static server (with `reuseExistingServer` only outside CI). Base URL is the harness origin.
- Specs use `*.spec.ts` so Vitest's `plugin/src/**/*.test.*` include never collects them.
- **WebGPU determinism:** no test requires a GPU adapter. Tests asserting unsupported-WebGPU states install a Playwright init script (`navigator.gpu` unavailable) before frames load so the error path is deterministic on every machine. Other UX tests assert editor/panel behavior and never require preview or export success; any preview error shown without a GPU is acceptable and must not block the tested flow.
- **Test files:** separate specs for registration/handshake, editor edit/dirty/save, validation display, panel synchronization/no-active state and panel export settings, unsupported WebGPU/export panel UX, and theme updates.

### CI workflow gating and skip semantics

Create `.github/workflows/e2e.yml` (human-landed due the factory scope guard):

- Trigger on `pull_request` events `[opened, synchronize, reopened, ready_for_review, labeled, unlabeled]`; no `push`/`main` trigger.
- One job named `Playwright E2E` with a job-level `if` that excludes `github.head_ref` starting with `factory/spec/issue-` or `factory/archive/issue-`, and excludes PRs whose labels contain `skip-e2e`. Because the condition is on the job, GitHub reports the required check as skipped/successful rather than pending when excluded; label events re-evaluate it when `skip-e2e` is added or removed.
- Steps: checkout PR head, set up Node 22 with npm cache, `npm ci`, install Chromium with system dependencies (`npx playwright install --with-deps chromium`), and run `npm run e2e`. Use the existing repository action versions and read-only permissions.
- Required-check branch protection and creation of the `skip-e2e` label are repository-admin setup steps outside the workflow file. The existing `scripts/factory/checks.sh` and other factory workflows are untouched; `factory/impl/issue-*` PRs carry normal branches and therefore run E2E.
- Alternative considered: putting E2E in `scripts/factory/checks.sh`. Rejected because the issue/clarification keeps the deterministic factory gate off-limits to agents and browser E2E is slower and skipped for spec/archive/docs-only PRs.

## Risks / Trade-offs

- **Factory scope guard blocks `.github/workflows/e2e.yml` for AI builders** → Plan implementing test infrastructure under `e2e/` and root config as normal builder work, and treat adding the workflow file plus required check/label as explicit human follow-up; do not change `scripts/factory/checks.sh`.
- **Harness protocol drift from the real shell** → Reuse SDK protocol types/helpers and the real built plugin pages; keep the shell-side message set small and grounded in SDK clients; assert plugin console/protocol errors fail tests.
- **Cross-origin timing and iframe readiness flakiness** → Expose readiness from the harness state (handshake complete, panel mounted, snapshot received) and use Playwright auto-waiting/expect polling instead of fixed sleeps; cancel in-flight runs with workflow concurrency.
- **WebGPU presence differs across local/CI machines** → Never assert preview success; force the unsupported-WebGPU scenario with an init script and keep all verified UX flows independent of GPU adapters.
- **Vite dev server for the harness relies on workspace-hoisted tooling** → Keep a single Vite version in the workspace and start harness/plugin servers through explicit root/Playwright scripts; fallback is adding an explicit root Vite dev dependency if hoisting changes.
- **Skipped required check semantics can vary with branch-protection configuration** → Use a job-level condition as clarified and document that branch protection must require the `Playwright E2E` job/check; adding/removing `skip-e2e` triggers `labeled`/`unlabeled` events so the check is re-evaluated.
- **Fork PRs and secrets** → Workflow uses only `contents: read` and no secrets; Playwright runs entirely against local servers.

## Migration Plan

1. Add `@playwright/test` at the root and the root `e2e` script; add `playwright.config.ts`, the plugin static server, harness host app, fixtures, and specs under `e2e/`.
2. Verify locally with `npm run e2e` after `npm ci` and `npx playwright install chromium`; verify `npm test`, `npm run lint`, `npm run typecheck`, `npm run build`, and `bash scripts/factory/checks.sh` remain unchanged and passing.
3. Human follow-up: land `.github/workflows/e2e.yml`, create the `skip-e2e` label, and configure `Playwright E2E` as a required PR check in branch protection.
4. Rollback is a normal revert of test/config files and removal of the workflow file; no production data, schema, manifest, or SDK changes are involved.

## Open Questions

None. The clarification fixed the harness boundary, pre-merge PR gating with branch/label skips, and non-WebGPU smoke coverage.
