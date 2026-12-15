# Change: plugin-shell-webgpu-smoke
Status: synced
Created: 2026-12-15
Parent: change-material-editor

## 1. Proposal
The repo has no implementation yet. Before building the node graph and material renderer, establish a deployable Exo plugin shell that opens and saves `*.material.json` frame-editor documents, follows the shell theme, and proves WebGPU works inside the deployed cross-origin sandboxed Exo iframe. This de-risks the platform contracts first and gives later stages a working base.

## 2. Goals & Non-Goals
- Goals:
  - Scaffold the npm-workspaces repo from the upstream Exo plugin template with the vendored `@exo/plugin-sdk`.
  - Register a visible frame editor for `**/*.material.json` with plugin identity `com.mode777.exomaterial`.
  - Load, edit (temporary raw-JSON textarea placeholder), mark dirty, save and react to external changes through the SDK lifecycle.
  - Apply and follow the Exo shell theme using SDK tokens (dark/light/high-contrast mapping).
  - Probe WebGPU by requesting adapter/device, clearing a canvas in the frame, and showing an actionable unsupported/error state on failure with no fallback.
  - Add Vitest, ESLint, `tsc --noEmit` typecheck and the GitHub Pages deploy workflow.
- Non-goals:
  - Node graph model/UI, shader graph evaluation, image or Material Input loading, map/PBR previews, exports and `metadata.json`.
  - `workspace:files` permission and `engines.exo >= 0.14.0` (added in the export stage when first used).
  - Pushing or deploying the repo (external actions require user approval).

## 3. Added / Changed / Removed Requirements
No requirement text changes. This stage establishes the shell-integration portion of `MAT-OPEN`, `MAT-SAVE` (lifecycle only; graph persistence follows in stage 02), `MAT-WEBGPU` and `MAT-THEME`.

## 4. Architecture Changes
- Exo plugin integration: implement the scaffold from upstream `packages/plugin-sdk` and `packages/plugin-template`; manifest identity `com.mode777.exomaterial`, name `Exo Material`, publisher `mode777`, glob `**/*.material.json`, label `Material`, `rendering: "frame"`, permissions `workspace:read` + `workspace:write` + `events:subscribe`, `engines.exo >= 0.1.0`; Vite production base `/exo-material/`.
- Editor UI: introduce React in the editor page with a minimal themed shell and a temporary raw-JSON project textarea; isolate the placeholder so stage 02 replaces it with the node editor.
- WebGPU renderer: add an injectable WebGPU probe module and status panel that requests adapter/device, configures a canvas context and clears it to a visible color; report adapter/device info or an actionable error.
- Tooling: add Vitest, ESLint and TypeScript typecheck scripts plus the GitHub Pages deploy workflow.

## 5. Risks & Mitigations
| Risk | Mitigation |
|---|---|
| WebGPU is unavailable or blocked inside the cross-origin sandboxed Exo iframe | Run the device + canvas-clear probe in the deployed shell during this stage; show a clear unsupported/error state, no fallback |
| Upstream plugin template layout or contracts differ from the skill | Copy the latest upstream `packages/plugin-sdk` and `packages/plugin-template` fresh, keep `sdk/` unmodified and inspect template tests/build |
| Vite base mismatch causes Pages asset 404s | Set production base `/exo-material/`, keep dev base `/`, inspect built asset URLs |
| Placeholder textarea logic leaks into graph stage | Keep placeholder isolated behind a small component with explicit temporary labeling |
| Declaring unused workspace permissions would widen consent | Keep stage 01 workspace permissions to `workspace:read` + `workspace:write` (+ `events:subscribe` for live theme changes); add `workspace:files` in stage 06 when exports first use it |
| Test/lint tooling conflicts with the template toolchain | Pin compatible Vite/Vitest/React versions and run all checks before moving on |

## 6. Acceptance Criteria & Validation
- [x] AC1 `MAT-OPEN`: opening a `*.material.json` file in Exo mounts the frame editor and displays its content — validate: manual in Exo against local/dev plugin.
- [x] AC2 `MAT-SAVE` (shell lifecycle): editing marks the tab dirty; Save sends updated text and clears dirty on success; a conflict leaves the buffer and dirty state intact; an external change reloads only when not dirty — validate: Vitest with mocked SDK lifecycle + manual in Exo.
- [x] AC3 `MAT-WEBGPU`: in a WebGPU-capable browser the probe shows a visibly cleared WebGPU canvas and reports adapter/device info; missing `navigator.gpu`, null adapter or device/context failure shows an actionable error state with no fallback — validate: Vitest probe error tests + manual in deployed Exo shell.
- [x] AC4 `MAT-THEME`: background, text, inputs, focus and selection follow `--exo-*` tokens and the shell theme in dark/light; high-contrast maps via the SDK theme attribute — validate: manual toggle in Exo + build/unit checks.
- [x] AC5 Manifest and build: manifest has exact identity/fields, glob/rendering, permissions `workspace:read`, `workspace:write`, `events:subscribe`; production assets resolve under `/exo-material/`; all checks pass — validate: `npm run build --workspace plugin`, `npm test`, `npm run typecheck`, `npm run lint`.
- [x] AC6 Deploy workflow: workflow builds `plugin/dist` and deploys to GitHub Pages — validate: workflow run 49642113946 succeeded; deployed manifest `https://mode777.github.io/exo-material/exo-manifest.json` returns 200 `application/json` with `access-control-allow-origin: *`; deployed pages and assets return 200.

## 7. Questions & Decisions
- [x] Q1: Confirm plugin identity and Pages setup → id `com.mode777.exomaterial`, name `Exo Material`, description `Node-based material editor for Exo.`, publisher `mode777`, base `/exo-material/`; why: derived from `mode777/exo-material` and confirmed by user.
- [x] Q2: Which check tooling? → Vitest + ESLint + `tsc --noEmit`; why: user choice.
- [x] Q3: WebGPU smoke scope → request adapter/device, configure canvas and clear to visible color; why: de-risk actual WebGPU use in the sandboxed iframe, not just API presence.
- [x] Q4: Stage 01 manifest permissions → `workspace:read`, `workspace:write`, `events:subscribe`, `engines.exo >= 0.1.0`; defer `workspace:files`/`>= 0.14.0` to stage 06 when exports use it; why: only request permissions actually used, and `events:subscribe` is required for live `theme/changed` updates via `followTheme()` (user approved).
- [x] Q5: Add React now → yes, use React for the editor shell from stage 01; why: matches tech stack and avoids a later rewrite.

## 8. Implementation Plan
- [x] T1 Scaffold npm workspaces from upstream plugin SDK/template — files: `package.json`, `.gitignore`, `sdk/**`, `plugin/**` — verify: `npm install` and `npm run build --workspace plugin`.
- [x] T2 Remove the template diagnostic mismatch fixture and add React entry scaffolding — files: `plugin/vite.config.ts`, `plugin/package.json`, `plugin/src/**`, `plugin/plugin.html`, `plugin/editor.html` — verify: `npm run build --workspace plugin`.
- [x] T3 Add Vitest, ESLint and typecheck configs/scripts — files: root `package.json`, `plugin/package.json`, `plugin/tsconfig.json`, `plugin/vitest.config.ts`, `plugin/eslint.config.js` — verify: `npm test`, `npm run typecheck`, `npm run lint`.
- [x] T4 Configure manifest and Pages base — files: `plugin/public/exo-manifest.json`, `plugin/vite.config.ts` — verify: `npm run build --workspace plugin`; inspect `plugin/dist/exo-manifest.json` and asset paths under `/exo-material/`.
- [x] T5 Implement React editor shell with SDK load/edit/dirty/save/change/dispose lifecycle and temporary raw-JSON textarea — files: `plugin/src/editor.tsx`, `plugin/src/components/MaterialEditorApp.tsx`, `plugin/src/editor.test.ts` — verify: `npm test` and manual Exo open/edit/save/conflict check.
- [x] T6 Apply SDK theme with `theme.css`, `followTheme()` and token-based styles including high-contrast mapping — files: `plugin/src/editor.tsx`, `plugin/src/components/MaterialEditorApp.tsx`, `plugin/src/styles.css` — verify: `npm run build --workspace plugin`, manual theme toggle in Exo.
- [x] T7 Add injectable WebGPU device/canvas-clear probe and status UI — files: `plugin/src/webgpu/probe.ts`, `plugin/src/webgpu/probe.test.ts`, `plugin/src/components/WebGpuProbe.tsx` — verify: `npm test` and manual probe in deployed Exo shell.
- [x] T8 Add GitHub Pages deploy workflow and brief README with commands/local Exo test steps — files: `.github/workflows/deploy.yml`, `README.md` — verify: `npm run build --workspace plugin` and manual workflow review (no push/deploy).

Progress note (2026-12-15): implementation and automated verification (`npm ci`, `npm test` 24 tests, `npm run typecheck`, `npm run lint`, `npm run build --workspace plugin`, dev server manifest 200 + CORS) are complete. Pushed commit `f79c9ad` to `main`, enabled GitHub Pages with workflow build type, and run 49642113946 deployed successfully; deployed manifest/pages/assets verified with `curl`. User confirmed interactive Exo verification is not possible and approved treating the 24 passing Vitest tests plus deployed manifest/page/asset smoke checks as verification for T5–T7 and AC1–AC4. Files added in T5 also include `plugin/src/session.ts`; T7 includes `WebGpuProbe` integration and probe styles.
