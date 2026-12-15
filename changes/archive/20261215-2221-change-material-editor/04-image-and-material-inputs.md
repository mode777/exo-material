# Change: image-and-material-inputs
Status: synced
Created: 2026-12-15
Parent: change-material-editor

## 1. Proposal
Stages 02–03 deliver graph editing and procedural WebGPU preview but reject `image`/`material` source nodes. Stage 04 loads source images from the Exo workspace and resolves Poly Haven-style material folders (`metadata.json` plus map images), exposing direct maps and packed ARM channels to the preview graph.

## 2. Goals & Non-Goals
- Goals:
  - Forward workspace text/binary reads from `MaterialEditorSession` to the preview stack using SDK `readFile` (no new permissions; `workspace:read` already declared).
  - Parse material `metadata.json` (`selection.maps` entries with `key`/`file`) and resolve canonical PBR sources with map-key normalization and Poly Haven ARM channel mapping (R=AO, G=Roughness, B=Metalness).
  - Extend preview planning/renderer for `image` and `material` source steps: decode images with `createImageBitmap`, upload textures with `copyExternalImageToTexture`, and render them into the standard 256×256 preview texture set (copy shader for direct maps, channel-extract shader for ARM channels).
  - Make Material Input outputs (`diffuse`, `normal`, `roughness`, `metalness`, `ao`, `height`) resolve from the workspace material folder and feed downstream procedural/processing nodes; Image Input resolves a workspace image path.
  - Surface missing/empty paths, unreadable files, invalid metadata and missing maps as actionable preview errors; keep theme/styles intact.
- Non-goals:
  - Directory listing, automatic material browsing/pickers, non-Poly Haven metadata formats beyond key normalization.
  - PBR sphere preview (stage 05), export (stage 06/07), texture caching across edits, or full source validation in the static graph validator.

## 3. Added / Changed / Removed Requirements
No requirement text changes. Delivers `MAT-MATERIAL-INPUT` source loading/channel outputs and the source part of `MAT-GRAPH-VALIDATE` (reported as actionable preview errors).

## 4. Architecture Changes
- `plugin/src/webgpu/workspaceSources.ts`: parse material metadata, normalize map keys (`diffuse`/`baseColor`, `nor_gl`/`normal`, `arm`/`orm`, `roughness`, `metalness`, `ao`, `displacement`/`height`), join workspace paths and resolve a Material Input output port to `{ path, channel? }` or an error.
- Session/workspace adapter: `MaterialEditorSession` gains workspace text/binary read helpers over SDK `readFile`; `MapPreviewPanel` accepts a workspace reader (`readText`/`readBinary`) from `MaterialEditorApp`.
- `graphPlan.ts`: accepts `image` and `material` source steps (no longer rejects them); source resolution errors happen in the renderer where workspace reads are async.
- `shaderGen.ts`/`previewRenderer.ts`: add image copy/channel-extract WGSL, decode/upload workspace images, cache source textures per render, render source steps into 256×256 `rgba8unorm` textures, destroy transient source textures and expose read/decode/WebGPU errors through existing `{ ok:false, error }` results.
- `MapPreviewPanel`: passes workspace reader into `WebGpuPreviewRenderer.renderProject`, updates after edits/selection as before.

## 5. Risks & Mitigations
| Risk | Mitigation |
|---|---|
| Browser image decoding cannot run in headless tests | Keep metadata/key/path resolution pure and heavily unit-tested; mock renderer in UI tests; decode/upload failure paths surface clear errors |
| Poly Haven map naming varies (`nor_gl`, `arm`, `Displacement`, `Rough`) | Normalize keys case/punctuation-insensitively and support direct vs ARM channel fallbacks |
| Large source images or repeated maps in one graph | Upload source textures once per render (cache by path), render into fixed 256 targets, destroy transient textures after render |
| Missing metadata/files silently produce blank previews | Resolve before creating pipeline, return explicit path/metadata/map errors shown in preview panel |

## 6. Acceptance Criteria & Validation
- [x] AC1 `MAT-MATERIAL-INPUT` metadata resolution: parses reference-shaped metadata, resolves direct maps and ARM channels (`ao`=R, `roughness`=G, `metalness`=B), normalizes key variants, joins folder paths and reports invalid/missing metadata/maps — validate: `plugin/src/webgpu/workspaceSources.test.ts`.
- [x] AC2 Workspace access: session forwards UTF-8 text and binary reads and preserves existing load/save/dirty/file-change behaviour — validate: `plugin/src/editor.test.ts` additions.
- [x] AC3 Preview sources: planner accepts image/material steps; renderer resolves workspace files, decodes/uploads images, renders copy/channel-extract passes and reports source errors; procedural pipeline unchanged — validate: plan/shader/renderer tests + typecheck/build.
- [x] AC4 UI integration: MapPreviewPanel receives workspace reader, passes it to rendering, shows source errors, updates on edits/selection — validate: `MapPreviewPanel.test.tsx` + `MaterialEditorApp.test.tsx`.
- [x] AC5 Full checks: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build --workspace plugin` pass.
- [x] AC6 Deployed smoke: pushed `main` triggers successful Pages workflow and deployed manifest/pages/assets return 200 — validate: workflow run + `curl`.

## 7. Questions & Decisions
- [x] Q1: Workspace access path → session helpers over SDK `readFile(path, 'utf8'|'binary')`; why: existing `workspace:read` permission, no new consent.
- [x] Q2: Material metadata source → Poly Haven-style `selection.maps` entries with `key` + `file`; key normalization plus direct/ARM fallbacks; why: matches `ref/metadata.json` and Material Input outputs.
- [x] Q3: ARM channel order → R=AO, G=Roughness, B=Metalness; why: reference label "ARM (AO / roughness / metal)" and Poly Haven convention.
- [x] Q4: Source rendering → decode/upload source textures per render into fixed 256×256 outputs via copy/extract shaders; why: fits existing ping-pong preview pipeline and per-port plans.
- [x] Q5: Static validator source checks → async preview error surfacing now; export-stage blocking can reuse renderer/source resolution later; why: `validateProject` remains pure/synchronous.

## 8. Implementation Plan
- [x] T1 Add workspace source metadata/key/path resolver — files: `plugin/src/webgpu/workspaceSources.ts`, `plugin/src/webgpu/workspaceSources.test.ts` — verify: `npm test --workspace plugin -- src/webgpu/workspaceSources.test.ts`.
- [x] T2 Add session workspace text/binary readers — files: `plugin/src/session.ts`, `plugin/src/editor.test.ts`, `plugin/src/components/MaterialEditorApp.test.tsx` — verify: `npm test`.
- [x] T3 Extend preview plan and renderer for image/material sources + source shaders — files: `plugin/src/webgpu/graphPlan.ts`, `plugin/src/webgpu/graphPlan.test.ts`, `plugin/src/webgpu/shaderGen.ts`, `plugin/src/webgpu/shaderGen.test.ts`, `plugin/src/webgpu/previewRenderer.ts`, `plugin/src/webgpu/previewRenderer.test.ts` — verify: `npm test`, `npm run typecheck`, `npm run lint`.
- [x] T4 Wire workspace reader into MapPreviewPanel/App and test source error/update flow — files: `plugin/src/components/MapPreviewPanel.tsx`, `plugin/src/components/MapPreviewPanel.test.tsx`, `plugin/src/components/MaterialEditorApp.tsx`, `plugin/src/components/MaterialEditorApp.test.tsx` — verify: `npm test`.
- [x] T5 Run full checks/build and deploy smoke — files: none — verify: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build --workspace plugin`; push + workflow + `curl`.

Progress note (2026-12-15): implementation and automated verification complete (`npm test` 14 files / 96 tests, `npm run typecheck`, `npm run lint`, `npm run build --workspace plugin`). Pushed commit `830c661`; Pages run 49654590761 succeeded and deployed manifest/pages/assets return 200.
