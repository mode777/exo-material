# Exo Material

Node-based material editor delivered as an Exo editor plugin. It opens `*.material.json` material projects in a frame editor and generates and exports PBR texture maps with metadata.

## Repository layout

```text
sdk/              vendored @exo/plugin-sdk (keep unmodified)
plugin/           Exo plugin pages and source
openspec/         OpenSpec baseline specs and change archive
scripts/factory/  deterministic checks and factory automation scripts
.github/          issue templates, factory workflows, Pages deploy
.opencode/agents/ factory role agents
.agents/skills/   project-scoped OpenSpec skills
ref/              reference material metadata
docs/             contributor architecture notes
```

See [docs/architecture.md](docs/architecture.md) for the framework/node
boundary, node registration contract, output-node capabilities, node bundle
layout and startup loading, dependency rules, and the checklist for adding a
node.

## Rendering boundary

WebGPU is mandatory for node shader evaluation, PBR map generation, 2D map previews, and export map rendering, with an actionable unsupported state and no fallback backend. The final PBR sphere display layer is presentation only and uses a standard PBR rendering library (`three.js` with `WebGLRenderer` and a metallic-roughness material); it is not a fallback for map generation, 2D previews, or export. The sphere display is fed by WebGPU-generated PBR maps and lit by the bundled local Poly Haven HDRI converted to a prefiltered environment map, with no runtime HDRI network fetch. Dragging orbits the sphere/material orientation while the camera and HDRI environment stay fixed in world space.

## Commands

```bash
npm install
npm run dev --workspace plugin     # serves http://localhost:5175/ with CORS
npm run build --workspace plugin   # typecheck + production build to plugin/dist
npm test
npm run typecheck
npm run lint
```

## AI factory

This repository uses the lightweight GitHub-native AI factory (from [mode777/ai-factory](https://github.com/mode777/ai-factory)) with OpenSpec. Issues are clarified and planned into OpenSpec changes before implementation, and human approvals gate the spec, implementation, and archive pull requests.

One-time GitHub setup (run from a checkout authenticated with `gh`):

```bash
gh secret set OPENCODE_API_KEY --repo OWNER/REPO
scripts/factory/setup-repo.sh --protect
# Optional additional approvers:
gh variable set FACTORY_APPROVERS --repo OWNER/REPO --body "alice,bob"
```

- Project context and OpenSpec rules live in `openspec/config.yaml`.
- Baseline capabilities live in `openspec/specs/`.
- Deterministic checks live in `scripts/factory/checks.sh` and run `npm test`, `npm run lint`, `npm run typecheck`, and `npm run build`.
- The Builder/Verifier workflow reuses an existing `factory/impl/issue-*` branch when present and merges the latest `main` before verification. If that produces conflicts, the Builder resolves them in the working tree while preserving both changes, then checks and independent verification run again.
- Factory PRs use `Refs #N` so implementation merges do not close issues early. Issues stay open through implementation and archive; `Factory / Finalize` labels `factory:done` and closes the issue only after the Archive PR merges. Blocked issues remain open with recovery guidance.
- Factory issue labels and slash commands run through one routing workflow, `Factory / Issue Events`. Factory state is modeled by `scripts/factory/state_machine.py`: an issue has at most one state label (`factory:<state>`), `set_state.py` validates automation transitions, Clarifier/Planner validate their own entry transitions, and a fallback guard job removes illegal or duplicate manual state labels with guidance. `factory:retrospective` is a non-state label.
- Every blocked issue/PR comment includes a **Needs human action** section with the exact next step. When approval is required (Spec, Implementation, or Archive PR), the factory posts a clear approval/merge checklist with the PR link and `factory/gate` requirement.
- If an issue is `factory:blocked` or `factory:review`, comment `/factory build` on the issue or its implementation PR to retry the existing branch: the factory syncs `main`, automatically resolves merge conflicts, and re-runs checks and verification.
- If archiving is blocked (`factory:blocked` or `factory:archive`), comment `/factory archive` on the issue. The factory retries archiving, attempts an automatic repair of the active OpenSpec change when deterministic validation fails, and opens or updates the Archive PR.
- When `main` advances, the `Factory / Sync Conflicts` workflow detects open conflicting implementation and archive PRs: implementation PRs start a Builder retry, and archive PRs are rebuilt from latest `main` through `Factory / Archive`. It comments on the PR with the outcome or a clear manual fallback.
- `Factory / Weekly Retrospective` runs every Monday at 07:00 UTC (and can be dispatched manually with `dry_run=true`). It feeds issues updated in the last 7 days to OpenCode, opens a `factory:retrospective` issue with suggested AI-factory improvements, and posts nothing when no issues were handled.
- Open a **Factory feature request** or **Factory bug report** issue, then apply the `factory:intake` label to start the Clarifier. Use `/factory clarify`, `/factory ready`, `/factory build`, and `/factory review` as described in the factory README.

## Local test against the deployed Exo shell

1. Run `npm run dev --workspace plugin`.
2. Open <https://mode777.github.io/exo-editor/> in Chrome or Edge and open a local folder as the workspace.
3. Add `http://localhost:5175/exo-manifest.json` as a plugin through the Extensions view/settings raw editor, or add it to the workspace `exo.json`.
4. Approve consent and open or create a `*.material.json` file.
5. Verify the plugin loads two separate frames: the material project graph in the editor frame and the **Material** native right-side panel (`secondary` location) shown and hidden through Exo's panel controls. Opening a material project, or switching back to an already-open material tab, should automatically show the Material panel through the shell's panel-request capability. A manual hide through Exo's panel controls stays hidden while you remain in the same material editor until the next open or tab activation; the native controls remain authoritative. There is no inline sidebar in the editor frame and no plugin-authored panel toggle.
6. Verify the panel follows the shell theme between dark, light, and high contrast, uses `--exo-*` tokens, and updates live while the theme changes.
7. In the panel, verify it shows the 2D map preview, PBR sphere preview, graph validation, export settings, and export controls, and does **not** show a connections list/removal UI or any WebGPU probe canvas, adapter name, vendor, architecture, or device details.
8. Edit the graph without saving and verify the panel's map preview, sphere preview, validation, and export source data update to the live unsaved editor buffer. Switch to another material tab or another surface and verify the panel follows the new active editor or shows the "No active material editor" state with no material sections.
9. Change resolution, format, or JPG quality in the panel's export settings and verify the active editor tab becomes dirty through the normal edit path and Save persists the change. Start an export from the panel and verify it writes maps and `metadata.json` through workspace files using the live project state without changing the project content or dirty state.
10. Verify the PBR sphere preview generates its maps on WebGPU at the project export resolution target (1k = 1024, 2k = 2048, 4k = 4096) or falls back to 1024 when the WebGPU device limit cannot support the requested size; an unsupported 1024 target shows an actionable error without lowering resolution or moving map generation off WebGPU. Verify the sphere display uses the standard library PBR preview with the bundled Poly Haven 1k HDRI asset (`kloppenheim_02_1k.hdr`, prefiltered with no runtime network fetch); drag orbits only the sphere/material orientation while the camera and HDRI environment remain fixed, stops on release/cancel, and keeps the project content and dirty state unchanged while orbiting. The 2D map preview stays at 256x256 on WebGPU.

### Manual shell verification checklist (when the Exo shell is unavailable)

- [ ] Exo panel controls show and hide the registered `material-sidebar` panel frame independently of the editor frame.
- [ ] Opening a material project and returning to its tab automatically shows the `material-sidebar` panel; a manual hide stays hidden until the next open or tab activation, and an unsupported or failing panel request never blocks graph editing.
- [ ] The panel page connects in `view` mode, follows `followTheme`, and renders from `panel.html`.
- [ ] Connections and WebGPU diagnostics are absent while WebGPU errors from previews or export remain visible and actionable.
- [ ] Unsaved graph edits and export-settings commands synchronize between editor and panel; panel export does not dirty the project.
- [ ] The sphere display is a library-based PBR preview lit by the fixed bundled HDRI, orbitable by pointer drag without rotating the environment, uses WebGPU map generation at the target/fallback resolution, and WebGPU map generation never falls back to another backend.

## Deploy

`.github/workflows/deploy.yml` builds `plugin/dist` and deploys it to GitHub Pages when `main` is pushed. The deployed manifest URL is `https://mode777.github.io/exo-material/exo-manifest.json`.
