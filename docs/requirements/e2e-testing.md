# e2e-testing Requirements

## Purpose

Provide a browser-level end-to-end safety net for the Exo Material plugin using a test-only simulated Exo host and a small set of non-WebGPU UX smoke tests run before pull request merge.

## Requirements

### Requirement: Simulate the Exo shell with a test-only harness

The repository SHALL provide a test-only fake Exo host that speaks the existing vendored Exo SDK shell protocol, loads the real built plugin pages in iframes, and serves an in-memory workspace. The harness SHALL NOT add production test hooks or modify the SDK, manifest, or protocol behavior.

#### Scenario: Plugin pages complete the shell handshake

- **WHEN** the harness loads a built plugin page in an iframe with the SDK's `exo-host`, `exo-mode`, and `exo-session` URL fragment and the page sends `plugin/ready`
- **THEN** the harness replies with a valid `shell/init` payload for that mode (including permissions, capabilities, workspace, theme, and mode-specific file/view data) and the plugin page connects without protocol errors

#### Scenario: Harness simulates workspace, save, and dirty state

- **WHEN** a plugin page reads or writes workspace files, reports dirty state, or returns save content after a shell save request
- **THEN** the harness serves and updates in-memory workspace files, records dirty state, accepts save content only through the SDK save handshake, and can reply with a shell save result

#### Scenario: Harness simulates panel and active editor lifecycle

- **WHEN** the harness shows or hides the material panel, switches the active material editor, or delivers a shell event
- **THEN** it sends the documented SDK messages/events to the affected plugin frames and the panel iframe receives the matching active-editor or local-event state

#### Scenario: Harness remains test-only

- **WHEN** production plugin source and build output are inspected
- **THEN** they do not import or expose harness/test-only APIs, and `sdk/`, the plugin manifest, and protocol behavior remain unchanged

### Requirement: Provide isolated fixture data and local serving

The E2E suite SHALL run Chromium against the locally built plugin and harness with a checked-in fixture workspace, without credentials or external network access. Fixtures SHALL include a valid schema v1 material project that exercises graph rendering and panel flows.

#### Scenario: Open a checked-in fixture material project

- **WHEN** an E2E test opens the fixture `*.material.json` project in the harness editor frame
- **THEN** the editor renders the fixture's saved node graph and shows no in-page application header

#### Scenario: Run without external dependencies

- **WHEN** the E2E suite runs locally or in CI
- **THEN** plugin pages, harness assets, and workspace fixtures are served from a local test server, and no credentials or external network requests are required

### Requirement: Cover non-WebGPU registration and editing UX flows

The Playwright suite SHALL cover plugin registration, project opening, graph editing with dirty reporting, and saving through the simulated shell without requiring WebGPU.

#### Scenario: Registration reports contributions

- **WHEN** the harness runs the plugin controller page in register mode and acknowledges registration
- **THEN** the controller completes registration and the harness records the `**/*.material.json` editor contribution and `material-sidebar` panel declaration

#### Scenario: Edit a graph and save through the host

- **WHEN** the user adds a node in the editor, the editor reports dirty, and the harness performs the shell save handshake
- **THEN** the saved `*.material.json` content contains the graph edit, the harness records the updated file, and the editor reports a clean state after the save result

### Requirement: Cover validation and panel synchronization UX flows

The Playwright suite SHALL cover validation issue display and native panel synchronization with the active material editor, including the no-active-editor state.

#### Scenario: Show validation issues in the panel

- **WHEN** the active material project fails graph validation
- **THEN** the panel's Validation section lists the issue with the existing message and code

#### Scenario: Synchronize live graph and export settings

- **WHEN** the editor content changes or the user changes export settings in the panel
- **THEN** the panel reflects the live editor state, export-setting changes update the editor project as a normal edit that marks it dirty, and no duplicate inline sidebar is rendered in the editor frame

#### Scenario: Handle no active material editor

- **WHEN** the panel is shown while no material editor is active
- **THEN** the panel shows the no-active-material-editor state and renders no preview or export controls for another surface

### Requirement: Cover unsupported WebGPU and export panel UX

The Playwright suite SHALL verify actionable unsupported-WebGPU states in previews and export without requiring a GPU adapter, and SHALL verify the export panel UX without asserting successful WebGPU map generation or export file bytes.

#### Scenario: Show actionable unsupported WebGPU errors

- **WHEN** preview or export code runs in the test browser with WebGPU unavailable
- **THEN** the affected preview and export sections show actionable error text, no WebGL fallback is used, and tests do not fail or time out solely because no GPU adapter exists

#### Scenario: Exercise export panel controls and failures gracefully

- **WHEN** the panel renders export settings and the user activates **Export maps** while WebGPU is unavailable
- **THEN** the export section shows the actionable failure, writes no files, and leaves the project content and dirty state unchanged

### Requirement: Cover shell theme updates

The Playwright suite SHALL verify that the editor and panel follow shell theme changes between dark, light, and high-contrast themes.

#### Scenario: Apply live theme changes

- **WHEN** the harness delivers shell theme changes to the mounted editor and panel frames
- **THEN** both frames update their applied theme state for dark, light, and high-contrast themes

### Requirement: Run E2E as a pre-merge pull request workflow

The repository SHALL provide a dedicated GitHub Actions workflow that builds the plugin, installs Chromium, and runs the Playwright suite on ordinary pull requests as a required merge check. It SHALL skip bot-triggered runs on factory implementation branches (handled automatically by the factory build loop) and opted-out PRs at job level so the check resolves without running, and SHALL NOT alter `scripts/factory/checks.sh`. The factory SHALL run `scripts/factory/e2e.sh` automatically after deterministic checks pass on a conflict-free branch, retry implementation on failure, and publish the `Playwright E2E` status only when E2E passes.

#### Scenario: Run on ordinary pull requests

- **WHEN** a pull request is opened, synchronized, reopened, marked ready for review, or relabeled on a normal branch
- **THEN** the E2E workflow installs Chromium, builds the plugin, runs the E2E suite, and reports success or failure as its job result

#### Scenario: Skip bot-triggered factory implementation runs in PR workflow

- **WHEN** a pull request head branch starts with `factory/impl/issue-` and the event actor is `github-actions[bot]`
- **THEN** the PR E2E workflow skips Playwright and the factory build loop runs `scripts/factory/e2e.sh` automatically after deterministic checks pass and the branch has no merge conflicts

#### Scenario: Human updates to factory branches still run PR workflow E2E

- **WHEN** a human updates a `factory/impl/issue-*` pull request
- **THEN** the PR E2E workflow runs Playwright normally

#### Scenario: Retry implementation when factory E2E fails

- **WHEN** the factory E2E check fails after deterministic checks pass
- **THEN** the Builder is automatically retried with the E2E failure output, and the PR is not marked ready for human review until E2E passes

#### Scenario: Skip docs-only pull requests by label

- **WHEN** a pull request carries the `skip-e2e` label
- **THEN** the E2E job is skipped without running Playwright and the required check resolves as successful, and removing the label re-runs the check on the label event

#### Scenario: Block merge on E2E failure

- **WHEN** the E2E suite fails on a pull request that is not skipped
- **THEN** the workflow job fails so the required check blocks merge until fixed

#### Scenario: Keep existing factory verification unchanged

- **WHEN** deterministic factory checks run
- **THEN** `scripts/factory/checks.sh` still runs only the existing test, lint, typecheck, and build commands without installing browsers or running E2E

### Requirement: Keep E2E additive to existing verification

Adding E2E tooling SHALL NOT replace or weaken existing Vitest tests, and SHALL NOT change production behavior, schema v1 data, rendering rules, or the plugin manifest.

#### Scenario: Existing tests remain independent

- **WHEN** `npm test` runs in the plugin workspace
- **THEN** the Vitest suites run unchanged and Playwright specs are not collected by Vitest

#### Scenario: Production behavior stays unchanged

- **WHEN** the plugin is built and run without the E2E harness
- **THEN** its user-visible behavior, manifest, permissions, WebGPU-only rendering with no fallback, and export workspace write flow remain unchanged
