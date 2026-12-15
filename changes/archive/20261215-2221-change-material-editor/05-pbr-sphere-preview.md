# Change: pbr-sphere-preview
Status: synced
Created: 2026-12-15
Parent: change-material-editor

## 1. Proposal
Stages 03–04 give a 2D map preview from procedural and workspace sources. Stage 05 adds the second preview surface: a real-time lit PBR sphere in the right-side panel built from the graph's configured PBR map outputs (base color, normal, roughness, metalness, AO), with sensible defaults for missing maps.

## 2. Goals & Non-Goals
- Goals:
  - Build a sphere preview plan combining the plans for all configured PBR shading map outputs (`baseColor`, `normal`, `roughness`, `metalness`, `ao`), deduplicating shared node steps.
  - Add a WGSL PBR sphere shader: ray-sphere fullscreen pass, spherical map sampling, tangent-space normal mapping, Cook-Torrance-style lighting with ambient/AO and tone mapping; missing maps use solid fallbacks (white/black/gray/flat normal).
  - Extend `WebGpuPreviewRenderer` with `renderSphere(project, workspace)` reusing device, pipelines, source texture loading and step execution; return actionable validation/source/render errors.
  - Add `PbrSpherePanel` in the right sidebar with canvas, loading/error states and disposal, re-rendering on project/workspace changes.
  - Unit-test sphere plan deduplication/map keys, WGSL generation and panel interactions with mocked renderer.
- Non-goals:
  - Scene/environment lighting, IBL, displacement tessellation, animation/orbit controls, export-time rendering changes.
  - Reusing one WebGPU device across map/sphere panels (each panel owns its renderer in v1).

## 3. Added / Changed / Removed Requirements
No requirement text changes. Delivers `MAT-PREVIEW-PBR`.

## 4. Architecture Changes
- `plugin/src/webgpu/pbrPlan.ts`: `buildSpherePlan(project, resolution)` validates, builds plans for configured PBR map outputs, merges steps by `nodeId:portId` keeping dependency order and records map texture keys; returns error when graph invalid or no map outputs configured.
- `plugin/src/webgpu/pbrShader.ts`: `generateSphereShader()` WGSL with sampler + five map bindings, ray-sphere hit, spherical UV, tangent-space normal perturbation, metallic/roughness PBR lighting, ambient/AO and tone map.
- `previewRenderer.ts`: refactor step encoding into a reusable helper; add `renderSphere(project, workspace)`, sphere pipeline creation and solid fallback textures (white, black, gray, flat normal); dispose all new resources.
- `PbrSpherePanel.tsx`: right-side sphere canvas panel mirroring MapPreviewPanel's lifecycle; integrated into `MaterialEditorApp` sidebar.
- Tests: `pbrPlan.test.ts`, `pbrShader.test.ts`, `PbrSpherePanel.test.tsx`; update existing app/map mocks and renderer setup tests.

## 5. Risks & Mitigations
| Risk | Mitigation |
|---|---|
| WGSL sphere shader cannot be compiled in headless tests | Keep WGSL straightforward/standard; test structural bindings/functions; surface pipeline creation errors in panel |
| Shared graph steps evaluated twice when multiple maps use one node | Deduplicate merged sphere plan steps by `nodeId:portId` while preserving dependency order |
| Missing map outputs cause blank/invalid sphere | Bind explicit solid fallback textures per missing map; require at least one map output |
| Two preview panels create two devices | Accept for v1 (documented); dispose renderers on unmount; optimize later if needed |

## 6. Acceptance Criteria & Validation
- [x] AC1 `MAT-PREVIEW-PBR` sphere plan: configured PBR maps resolve to output texture keys; shared dependency steps dedupe; invalid graph/no map outputs return clear errors — validate: `plugin/src/webgpu/pbrPlan.test.ts`.
- [x] AC2 PBR sphere shader: WGSL declares sampler + five map bindings, ray-sphere/tangent normal/PBR lighting code and standard vertex/fragment entry points — validate: `plugin/src/webgpu/pbrShader.test.ts`.
- [x] AC3 Sphere rendering: `renderSphere` creates pipeline/fallback textures, executes merged steps once, binds map textures or fallbacks, renders to canvas, handles errors and disposes — validate: `npm test`, typecheck/lint/build.
- [x] AC4 Sphere panel: right sidebar shows sphere canvas, updates after graph edits, surfaces errors, disposes on unmount — validate: `PbrSpherePanel.test.tsx` + `MaterialEditorApp.test.tsx`.
- [x] AC5 Full checks: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build --workspace plugin` pass.
- [x] AC6 Deployed smoke: pushed `main` triggers successful Pages workflow and deployed manifest/pages/assets return 200 — validate: workflow run + `curl`.

## 7. Questions & Decisions
- [x] Q1: Sphere lighting model → simple fixed directional + ambient Cook-Torrance-style PBR shader without IBL; why: preview value with minimal shader complexity.
- [x] Q2: Missing map outputs → solid fallback textures (white base/AO, flat normal, mid-gray roughness, black metalness); require at least one configured map output; why: safe defaults without hiding empty graphs.
- [x] Q3: Panel structure → separate `PbrSpherePanel` with its own renderer instance; why: independent canvas lifecycle and straightforward tests, acceptable v1 device cost.
- [x] Q4: Sphere map projection → spherical coordinates from object normal, tangent basis for normal map; why: no UVs on procedural sphere, preserves normal detail.

## 8. Implementation Plan
- [x] T1 Add sphere plan builder and tests — files: `plugin/src/webgpu/pbrPlan.ts`, `plugin/src/webgpu/pbrPlan.test.ts` — verify: `npm test --workspace plugin -- src/webgpu/pbrPlan.test.ts`.
- [x] T2 Add PBR sphere WGSL shader and tests — files: `plugin/src/webgpu/pbrShader.ts`, `plugin/src/webgpu/pbrShader.test.ts` — verify: `npm test --workspace plugin -- src/webgpu/pbrShader.test.ts`.
- [x] T3 Extend preview renderer with sphere pipeline/fallbacks and `renderSphere` — files: `plugin/src/webgpu/previewRenderer.ts` — verify: `npm test`, `npm run typecheck`, `npm run lint`.
- [x] T4 Add PbrSpherePanel and integrate into editor sidebar with tests — files: `plugin/src/components/PbrSpherePanel.tsx`, `plugin/src/components/PbrSpherePanel.test.tsx`, `plugin/src/components/MaterialEditorApp.tsx`, `plugin/src/components/MaterialEditorApp.test.tsx`, `plugin/src/styles.css` — verify: `npm test`.
- [x] T5 Run full checks/build and deploy smoke — files: none — verify: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build --workspace plugin`; push + workflow + `curl`.

Progress note (2026-12-15): implementation and automated verification complete (`npm test` 17 files / 105 tests, `npm run typecheck`, `npm run lint`, `npm run build --workspace plugin`). Pushed commit `64be67c`; Pages run 49655913852 succeeded and deployed manifest/pages/assets return 200.
