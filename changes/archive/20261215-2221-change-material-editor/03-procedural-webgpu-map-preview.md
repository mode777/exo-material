# Change: procedural-webgpu-map-preview
Status: synced
Created: 2026-12-15
Parent: change-material-editor

## 1. Proposal
Stage 02 delivers the node graph editor and validation. Stage 03 adds the first real material evaluation: compile the procedural part of the graph (generators, filters/blends/ramp, math/channel nodes, map outputs) into WebGPU passes and render the selected map output in a right-side 2D preview that updates after graph edits.

## 2. Goals & Non-Goals
- Goals:
  - Build a deterministic preview execution plan from a validated graph and selected `map-output` node (topological steps for only reachable output ports).
  - Generate WGSL fragment shaders + uniform packing for procedural generators (`noise`, `voronoi`, `gradient`, `checker`), `blur`, `mix`, `color-ramp`, `math`, `channel-split`, `channel-merge` and identity/map-output resolution.
  - Execute steps on WebGPU into 256×256 `rgba8unorm` offscreen textures and blit the selected map output to a visible canvas.
  - Add `MapPreviewPanel` in the right sidebar with map selector, canvas, loading/error states, WebGPU device/context failure messages and disposal; refresh after graph/param/connection edits.
  - Report validation errors or unsupported source nodes (`image`, `material` until stage 04) instead of rendering a broken preview.
  - Unit-test the planner, WGSL/uniform generation and panel behaviour with mocked renderer.
- Non-goals:
  - Loading image/material source files (stage 04), PBR sphere preview (stage 05), exports (stage 06/07).
  - Multi-pass blur quality, mipmaps, caching across edits, pan/zoom preview, resolution matching export size.

## 3. Added / Changed / Removed Requirements
No requirement text changes. Delivers `MAT-PREVIEW-MAP` and extends `MAT-WEBGPU` rendering and `MAT-GRAPH-VALIDATE` preview blocking.

## 4. Architecture Changes
- `plugin/src/webgpu/graphPlan.ts`: `buildPreviewPlan(project, outputNodeId, resolution)` validates graph, resolves selected map-output source and emits topologically ordered per-output-port render steps with resolved input bindings, params and missing-optional fallbacks.
- `plugin/src/webgpu/shaderGen.ts`: `generateNodeShader(step, resolution)` returns WGSL + binding plan + packed `Float32Array` uniform values. All outputs are RGBA8; grayscale values replicate in RGB. One fragment pass renders a full-screen triangle per required output port.
- `plugin/src/webgpu/previewRenderer.ts`: `WebGpuPreviewRenderer` owns device/context, offscreen textures/textures disposal, pipeline cache, uniform buffers, per-step render passes and final blit to the canvas. Missing WebGPU/adapter/device/context or shader errors surface actionable messages with no fallback.
- New `MapPreviewPanel` component: map-output selector, 256×256 preview canvas, status/error text; initializes renderer once, re-renders on project/selection changes and disposes on unmount. Integrated into `MaterialEditorApp` sidebar; existing WebGPU probe remains diagnostics.
- Tests: `graphPlan.test.ts`, `shaderGen.test.ts`, `MapPreviewPanel.test.tsx` (mocked renderer).

## 5. Risks & Mitigations
| Risk | Mitigation |
|---|---|
| WGSL syntax/runtime errors cannot run in headless vitest | Keep generated WGSL small and standard; test exact bindings/structures and helper logic; surface shader compile errors in UI; verify build/deploy |
| Preview refresh on every drag/param change could be costly | Fixed 256×256 target; coalesce async renders with cancellation token; only reachable nodes evaluated |
| Graph edits create transient invalid states | Do not render on validation errors; show first validation message in preview panel |
| Image/material nodes exist in catalog before stage 04 | Planner returns explicit unsupported-source error; stage 04 replaces with real inputs |
| Resource leaks on unmount/remount | Dispose textures/buffers/device and cancel in-flight render in renderer/component cleanup |

## 6. Acceptance Criteria & Validation
- [x] AC1 `MAT-PREVIEW-MAP` planner: valid procedural graph produces topologically ordered steps for selected map output and ignores unreachable nodes; missing/invalid graph or output returns clear error — validate: `plugin/src/webgpu/graphPlan.test.ts`.
- [x] AC2 shader generation: each procedural node/output variant generates WGSL with expected bindings/functions and correct uniform packing; optional inputs use fallback defaults — validate: `plugin/src/webgpu/shaderGen.test.ts`.
- [x] AC3 WebGPU preview execution: renderer creates device/textures/pipelines, runs steps, blits output to canvas, handles failures and disposes resources — validate: `npm run typecheck`, build, unit tests (GPU runtime is best-effort in headless env).
- [x] AC4 Preview panel UI: right sidebar shows map selector + canvas; switches selected map; re-renders after graph edits; shows validation/unsupported/WebGPU errors; handles unmount cleanup — validate: `plugin/src/components/MapPreviewPanel.test.tsx`.
- [x] AC5 Full checks: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build --workspace plugin` pass.
- [x] AC6 Deployed smoke: pushed `main` triggers successful Pages workflow and deployed manifest/pages/assets return 200 — validate: workflow run + `curl`.

## 7. Questions & Decisions
- [x] Q1: Preview resolution → fixed 256×256 for v1 preview; why: responsive preview independent of 1k/2k/4k export settings.
- [x] Q2: Evaluation model → one WGSL pass per required node output port with ping-pong textures and a final blit; why: simple correctness, easy to extend for image/material inputs in stage 04.
- [x] Q3: Map selection → default first configured `map-output` node, selectable via dropdown; why: matches MAT-PREVIEW-MAP selected map concept.
- [x] Q4: Unsupported nodes in stage 03 → planner error listing `image`/`material` until stage 04; why: staged roadmap boundary and clear user feedback.
- [x] Q5: Blur implementation → single-pass 3×3 box blur scaled by radius; why: no multi-pass complexity for preview stage.

## 8. Implementation Plan
- [x] T1 Add preview plan builder — files: `plugin/src/webgpu/graphPlan.ts`, `plugin/src/webgpu/graphPlan.test.ts` — verify: `npm test --workspace plugin -- src/webgpu/graphPlan.test.ts`.
- [x] T2 Add WGSL shader generation and uniform packing — files: `plugin/src/webgpu/shaderGen.ts`, `plugin/src/webgpu/shaderGen.test.ts` — verify: `npm test --workspace plugin -- src/webgpu/shaderGen.test.ts`.
- [x] T3 Add WebGPU preview renderer — files: `plugin/src/webgpu/previewRenderer.ts` — verify: `npm run typecheck`, `npm run lint`, `npm run build --workspace plugin`.
- [x] T4 Add MapPreviewPanel and integrate into editor sidebar — files: `plugin/src/components/MapPreviewPanel.tsx`, `plugin/src/components/MaterialEditorApp.tsx`, `plugin/src/styles.css`, `plugin/src/components/MapPreviewPanel.test.tsx` — verify: `npm test`, `npm run typecheck`, `npm run lint`.
- [x] T5 Run full checks/build and deploy smoke — files: none — verify: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build --workspace plugin`; push + workflow + `curl`.

Progress note (2026-12-15): implementation and automated verification complete (`npm test` 13 files / 88 tests, `npm run typecheck`, `npm run lint`, `npm run build --workspace plugin`). Pushed commit `fb45ca4`; Pages run 49651089643 succeeded and deployed manifest/pages/assets return 200.
