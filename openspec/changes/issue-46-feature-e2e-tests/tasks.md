# Tasks

## 1. E2E tooling, local serving, and fixtures

- [x] 1.1 Add `@playwright/test` to root `devDependencies` and a root `e2e` script that builds the plugin (`npm run build --workspace plugin`) and runs `playwright test`; add `playwright.config.ts` with a Chromium-only project, `testDir: 'e2e/tests'`, and a `webServer` array starting the harness Vite server and plugin static server. Update `package-lock.json` by installing, and verify `npx playwright test --list` loads the config without errors and existing root scripts are unchanged.
- [x] 1.2 Add `e2e/server.mjs` to serve the built `plugin/dist` under `/exo-material/` on the local plugin port (including correct content types and 404/fallback handling) and verify after `npm run build --workspace plugin` that `/exo-material/plugin.html`, `/exo-material/editor.html`, and `/exo-material/panel.html` are reachable and missing assets return 404.
- [x] 1.3 Add checked-in fixture workspace files under `e2e/fixtures/workspace/` containing a valid schema v1 material project (Noise connected to Material Output `baseColor`) and an invalid graph fixture with an unconnected required input, and seed them into the harness's in-memory workspace. Verify a Playwright smoke check loads the harness page, sees both fixture paths in workspace state, and sees the valid project JSON content.
- [x] 1.4 Add `e2e/README.md` documenting the harness boundary, how to run `npm run e2e` locally (including browser install), the fixture layout, and the CI skip label/branch rules; verify the documented commands match root `package.json` scripts and every referenced path exists.

## 2. Fake Exo host protocol, editor flows, and save/dirty tests

- [x] 2.1 Implement the harness host page under `e2e/harness/` (Vite TypeScript app) with cross-origin iframe loading, the SDK protocol envelope listener, and mode-appropriate `shell/init` handshake plus registration handling (`plugin/register`, `plugin/register-complete` → `shell/register-ack`). Add `e2e/tests/registration.spec.ts` asserting the controller page completes registration in register mode and records the `**/*.material.json` editor contribution and `material-sidebar` panel declaration; verify the spec passes with `npx playwright test e2e/tests/registration.spec.ts`.
- [x] 2.2 Add harness in-memory workspace operations (`plugin/request-file`, `plugin/write-file`, `plugin/mkdir`, `plugin/stat`, scripted `plugin/request-files`, and `shell/error` responses) and editor iframe session management with the required init file metadata, capabilities, and permissions. Verify `e2e/tests/editor.spec.ts` opens the valid fixture project and renders its graph nodes without an in-page application header.
- [x] 2.3 Add harness save/dirty handling (`plugin/dirty`, test-triggered `shell/request-save`, `plugin/save-content`, workspace file update with version bump, `shell/save-result`, and a save-failure hook). Extend `e2e/tests/editor.spec.ts` to add a node through the category menu, assert dirty state is reported, save through the harness, assert updated `*.material.json` content and clean state, and assert a failed save leaves the editor dirty; verify the spec passes.
- [x] 2.4 Add harness panel/view lifecycle (`plugin/request-panel`, show/hide panel iframe, `shell/panel-result`), subscription handling (`plugin/subscribe`/`plugin/unsubscribe` → `shell/subscribed`), local-event relay (`plugin/publish` → `shell/published` + `shell/event`), and `editor/active` event delivery. Verify via the panel spec added in task 3.1 (or a focused harness check) that a panel iframe handshakes in view mode with the current active editor and receives editor local events.

## 3. Panel, validation, WebGPU, and theme smoke tests

- [x] 3.1 Implement `e2e/tests/panel.spec.ts` verifying panel rendering (map preview, PBR sphere, validation, export settings, export controls, absence of connection management/WebGPU diagnostics and duplicate inline editor sidebar), live editor-state synchronization, panel export-settings changes marking the editor dirty through the normal edit path, and the no-active-material-editor state after switching active editor; verify the spec passes.
- [x] 3.2 Implement `e2e/tests/validation.spec.ts` opening the invalid fixture and verifying the panel's Validation section lists the missing-required-input issue message/code and updates when the graph becomes valid from an editor edit; verify the spec passes.
- [x] 3.3 Implement `e2e/tests/webgpu-export.spec.ts` with a Playwright init script making `navigator.gpu` unavailable before plugin frames load, asserting actionable unsupported-WebGPU error states in previews and on **Export maps**, no fallback rendering, no exported files written, and unchanged project content/dirty state; verify the spec passes without requiring a GPU adapter.
- [x] 3.4 Add harness `theme/changed` event delivery and implement `e2e/tests/theme.spec.ts` verifying both editor and panel frames apply dark, light, and high-contrast theme updates; verify the spec passes.

## 4. CI workflow, integration verification, and human repository setup

- [ ] 4.1 Add `.github/workflows/e2e.yml` configured for pull request events (`opened`, `synchronize`, `reopened`, `ready_for_review`, `labeled`, `unlabeled`) with a job-level condition skipping `factory/spec/issue-*` and `factory/archive/issue-*` head branches and PRs carrying `skip-e2e`, Node 22, Chromium installation, and `npm run e2e`. This file must be landed by a human because `scripts/factory/check_scope.py` rejects `.github/` edits by factory builders; verify the workflow YAML parses and the skip conditions/label trigger match `design.md`.
- [ ] 4.2 Human repository-admin follow-up (outside factory builder scope): create the `skip-e2e` label and require the `Playwright E2E` job/check in branch protection; verify a non-skipped PR runs E2E, a `skip-e2e` PR reports the check successful without running Playwright, and `factory/spec/issue-*`/`factory/archive/issue-*` PRs skip it.
- [x] 4.3 Run integration verification: `npm run e2e`, `bash scripts/factory/checks.sh`, and `npm test` must all pass; verify `scripts/factory/checks.sh` is unchanged, plugin Vitest does not collect Playwright specs, and no production plugin code, `sdk/`, manifest, existing tests, or main specs were modified.

## Workflow follow-up

- Archive the change after the project's review requirements are satisfied.
- Verify the archived result.
