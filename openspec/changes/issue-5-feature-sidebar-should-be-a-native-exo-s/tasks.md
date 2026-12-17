# Tasks

## 1. Native panel contribution and frame entry

- [x] 1.1 Add the native right-side panel contribution to `plugin/public/exo-manifest.json` (panel id `material-sidebar`, title `Material`, entry `panel.html`, right/secondary location) and extend the manifest test to assert the panel declaration and that `panel.html` exists; verify `npm test --workspace plugin -- src/manifest.test.ts` passes.
- [x] 1.2 Add `plugin/panel.html` and `plugin/src/panel.tsx` connecting in view mode with `connectBrowserPlugin()`, applying `followTheme(view, ...)` to the panel document, and mounting a placeholder `MaterialSidebarApp`; add `panel.html` to `plugin/vite.config.ts` build inputs; verify `npm run typecheck --workspace plugin` and `npm run build --workspace plugin` succeed and the built panel page is emitted.
- [x] 1.3 Update `plugin/src/controller.ts` to register `material-sidebar` via `connection.registration.registerPanel(...)` before `complete()` alongside the file-editor registration, and add/update a controller or registration test that fails if the panel is not registered; verify that test passes.

## 2. Compose the panel frame and remove the inline sidebar

- [x] 2.1 Remove the inline sidebar from `plugin/src/components/MaterialEditorApp.tsx`, including the connections list/removal UI and `WebGpuProbe`; remove dead WebGPU probe UI/CSS references while keeping actionable preview/export WebGPU errors; adapt `MaterialEditorApp.test.tsx` so editor-frame tests assert the graph/header remain and no inline sidebar sections render; verify `npm test --workspace plugin -- src/components/MaterialEditorApp.test.tsx` passes.
- [x] 2.2 Implement `MaterialSidebarApp` rendering `MapPreviewPanel`, `PbrSpherePanel`, `ValidationPanel`, `ExportSettingsPanel`, and `ExportPanel` from a panel bridge, with a no-active-material-editor state and theme-token styling, and with no connection-management UI or WebGPU probe/adapter information; add jsdom tests asserting the five sections render, connections/WebGPU probe details are absent, and the empty/no-active state renders; verify those tests pass.
- [x] 2.3 Add a typed editor↔panel bridge module (local state snapshot, state request, and export-settings command topics) using SDK `publishLocal`/`subscribeLocal`/`onLocalEvent`, an editor sync hook that publishes snapshots and applies export-settings patches through the normal `updateProject`/`updateExportSettings` path, and panel-side active-editor tracking via `view.activeEditor` and `editor/active`; add tests with fake clients/bridges covering request handshake, unsaved live edits, active-editor switches, non-active instance filtering, no-active state, capability errors, and dirty tracking on settings changes; verify those tests pass.

## 3. Panel export and workspace wiring

- [x] 3.1 Wire the view-backed panel bridge's workspace reader/writer (`readFile`, `mkdir`, `writeFile`) into the panel's `ExportPanel` and export-settings command handling, including actionable workspace capability/permission errors; add tests showing panel export uses the live project/settings and writes through workspace files without changing editor project content or dirty state; verify those tests pass.

## 4. PBR sphere preview resolution and orbit

- [x] 4.1 Add a sphere preview resolution resolver mapping project export resolution `1k/2k/4k` to `1024/2048/4096`, falling back to `1024` when the WebGPU device limit cannot support the requested size and returning an actionable error when `1024` is unsupported; use it in `buildSpherePlan`/`WebGpuPreviewRenderer` for generated map and sphere render targets, resize/configure the canvas backing store for the chosen target, and keep the 2D map preview at 256×256; add tests for 2k/4k targeting, 1k fallback, unsupported-1k error, and re-render on export resolution change; verify those tests pass.
- [x] 4.2 Add an orbit-state helper (pointer drag deltas with clamped pitch) and sphere shader orbit uniform/sampling, wire pointer down/move/up/cancel drag handling on the PBR sphere canvas, and cache generated sphere maps so orbit-only drags re-render only the final sphere pass; add unit/component/shader tests for drag orbit updates, release/cancel stopping, unchanged project content/dirty state, and map reuse; verify those tests pass.

## 5. Bundled HDRI lighting

- [x] 5.1 Fetch a low-resolution (1k) CC0 HDRI from Poly Haven's public API during implementation, commit it under `plugin/src/assets/hdri/`, and add an attribution/license note with asset id, source URL, and license; verify the asset is present, the license note is accurate, and `npm run build --workspace plugin` succeeds without network access.
- [x] 5.2 Implement Radiance RGBE HDRI decoding and equirectangular WebGPU texture upload (with actionable missing/invalid asset errors), bind the environment texture and orbit uniforms in the sphere shader/renderer, and use it for sphere environment lighting instead of only a fixed directional light; add decoder tests with a synthetic fixture, shader tests for the environment binding/sampling and orbit uniforms, and renderer tests for loading/failure behavior; verify those tests pass.
- [x] 5.3 Surface bundled-HDRI load/decode failures in `PbrSpherePanel` as an actionable error without WebGL fallback and ensure successful sphere rendering uses the bundled environment; add/update `PbrSpherePanel.test.tsx` coverage for HDRI loading and failure; verify those tests pass.

## 6. Documentation and integration verification

- [x] 6.1 Update `README.md` local shell verification steps to describe the native right-side panel, two frames, absence of connections/WebGPU diagnostics, live unsaved updates, export-settings dirty/save behavior, HDRI-lit orbitable high-resolution sphere, and the no-active-editor state; verify the documented steps match the implemented UI.
- [x] 6.2 Run `bash scripts/factory/checks.sh` and fix any test, lint, typecheck, or build failures; verify the command exits successfully.
- [x] 6.3 Manually verify against the Exo shell (or document the exact manual checks if the shell is unavailable): panel shows/hides with Exo controls, panel frame is separate from editor frame and follows theme, unsaved edits and settings changes sync, panel export does not dirty the project, sphere orbits/HDRI-lights at target/fallback resolution, and connections/WebGPU probe info are absent.

## Workflow follow-up

- Archive the change after spec, implementation, and archive review requirements are satisfied.
- Verify the archived result and baseline spec updates.
