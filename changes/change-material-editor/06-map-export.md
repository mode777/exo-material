# Change: map-export
Status: synced
Created: 2026-12-15
Parent: change-material-editor

## 1. Proposal
Users can preview materials, but exported PNG/JPG texture maps are still missing. Stage 06 renders every configured PBR map at the chosen 1k/2k/4k square resolution on WebGPU, encodes PNG/JPG and writes the files into a sibling export folder through Exo `workspace:files` without opening tabs or dirtying the material project.

## 2. Goals & Non-Goals
- Goals:
  - Add `workspace:files` permission and raise `engines.exo` to `>=0.14.0` in the manifest (human gate approved by user).
  - Add session workspace write/mkdir helpers over SDK `mkdir`/`writeFile`, checking `capabilities.workspaceFiles` and surfacing permission/capability/quota/conflict errors.
  - Add deterministic export path/name helpers (sibling folder derived from `*.material.json`, map suffixes, resolution pixel sizes).
  - Add `WebGpuExportRenderer.renderMapPixels(project, outputNodeId, resolution, workspace)` rendering a graph map at full export resolution, copying the output texture to a readback buffer and returning RGBA pixels; dispose resources.
  - Add pixel encoder using `OffscreenCanvas`/`HTMLCanvasElement` 2D `putImageData` + PNG/JPEG blob encoding.
  - Add `exportMaterialProject` orchestrator: validates graph, blocks export on validation errors, renders/encodes/writes all configured `map-output` maps in PBR order, reports exported files/folder or first actionable error.
  - Add `ExportPanel` button/status in sidebar showing target folder and export result; export never calls `session.setContent`/dirty.
- Non-goals:
  - `metadata.json` export (stage 07), overwrite confirmation dialogs, progress bars per map, cancellation mid-export, export of Material Input source copies.

## 3. Added / Changed / Removed Requirements
No requirement text changes. Delivers `MAT-EXPORT-MAPS`, `MAT-EXPORT-SETTINGS`, `MAT-EXPORT-WORKSPACE` and the export blocking portion of `MAT-GRAPH-VALIDATE`; manifest permission/engine change as approved.

## 4. Architecture Changes
- Manifest: permissions `workspace:read`, `workspace:write`, `events:subscribe`, `workspace:files`; `engines.exo: ">=0.14.0"`.
- Session bridge: optional `mkdir`/`writeFile`/`capabilities.workspaceFiles`; session exposes `ensureWorkspaceDirectory` and `writeWorkspaceFile`.
- `plugin/src/export/exportPaths.ts`: `EXPORT_RESOLUTION_PIXELS`, export base/folder derivation, map file suffixes (`diff`, `nor_gl`, `rough`, `metal`, `ao`, `disp`) and file paths.
- `plugin/src/webgpu/mapExporter.ts`: headless `WebGpuExportRenderer` (device/sampler/fallback/source textures/pipeline caches) evaluating a preview plan at full resolution and reading back output pixels with 256-byte row alignment.
- `plugin/src/export/imageEncode.ts`: RGBA pixels → PNG/JPEG bytes via OffscreenCanvas or HTMLCanvasElement.
- `plugin/src/export/exportMaterial.ts`: orchestrator + `ExportWorkspaceWriter` interface; validates project with `validateProject`, blocks on any error, iterates configured map outputs in PBR order, renders/encodes/writes, returns `{ folder, files }` or `{ error }`.
- `ExportPanel.tsx`: export button, target-folder hint, status/error; integrated into `MaterialEditorApp` sidebar with session workspace reader/writer. Export uses workspace files only and leaves project busy/dirty state untouched.

## 5. Risks & Mitigations
| Risk | Mitigation |
|---|---|
| Changing manifest permissions/engine triggers consent/version requirements | Explicit user approval before edit; manifest test updated; engines >=0.14.0 |
| WebGPU texture readback padding bugs | 256-byte aligned `bytesPerRow`, pack only `width*4` bytes per row, unit-test row packing helper if extracted |
| Headless tests cannot encode images or run GPU | Inject renderer/encoder in export orchestrator tests; test path helpers, orchestration ordering/error blocking; mock UI modules |
| Large 4k reads/writes exceed memory or workspace caps | Operate one map at a time, destroy readback buffers/textures, surface workspace write errors; 4k RGBA is 64 MiB readback transient |
| Export accidentally dirties/material project or opens tabs | Orchestrator never calls session.setContent; writes only via `workspace:files` helpers; UI tests assert session content unchanged |

## 6. Acceptance Criteria & Validation
- [x] AC1 `MAT-EXPORT-MAPS`/`MAT-EXPORT-SETTINGS`: orchestration validates graph, uses selected resolution pixels (1k/2k/4k) and format/quality, renders and writes every configured PBR map in deterministic order with correct file names/paths; invalid graph writes nothing — validate: `plugin/src/export/exportMaterial.test.ts`, `exportPaths.test.ts`.
- [x] AC2 PNG/JPG encoding and readback helpers: pixels encode via available canvas API; resolution/name helpers and row packing correct; encoder errors actionable — validate: `imageEncode.test.ts`, `exportPaths.test.ts`.
- [x] AC3 `MAT-EXPORT-WORKSPACE` + permission: manifest declares `workspace:files` and `engines.exo >=0.14.0`; session wraps `mkdir`/`writeFile`, handles unavailable capability/permission and workspace write errors — validate: `manifest.test.ts`, `editor.test.ts`.
- [x] AC4 UI: sidebar Export button disabled while exporting, shows success folder/file count or error; does not dirty or change project content — validate: `ExportPanel.test.tsx`, `MaterialEditorApp.test.tsx`.
- [x] AC5 Full checks: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build --workspace plugin` pass.
- [x] AC6 Deployed smoke: pushed `main` triggers successful Pages workflow and deployed manifest/pages/assets return 200 (manifest includes new permissions/engine) — validate: workflow run + `curl`.

## 7. Questions & Decisions
- [x] Q1: Manifest permission change → add `workspace:files`, bump `engines.exo` to `>=0.14.0`; why: required for derived export files (user approved human gate).
- [x] Q2: Export folder naming → sibling folder derived from project path with `.material.json` stripped (e.g. `/materials/rock.material.json` → `/materials/rock`); why: deterministic, workspace-local and shared with stage 07 metadata.
- [x] Q3: Export file names → `<base>_<suffix>_<resolution>.<format>` with suffixes `diff`, `nor_gl`, `rough`, `metal`, `ao`, `disp`; why: compact Poly Haven-style naming and shared with metadata.
- [x] Q4: Pixel readback/encoding → WebGPU texture copy to buffer with 256-byte row alignment, then canvas 2D `putImageData` + PNG/JPEG blob; why: browser-native encoding without adding image libraries; one map at a time.
- [x] Q5: Export overwrites existing files by default (workspace `writeFile` upsert); no metadata yet; why: repeatable export workflow, stage 07 adds metadata.

## 8. Implementation Plan
- [x] T1 Add export path/name helpers and tests — files: `plugin/src/export/exportPaths.ts`, `plugin/src/export/exportPaths.test.ts` — verify: `npm test --workspace plugin -- src/export/exportPaths.test.ts`.
- [x] T2 Add session workspace write/mkdir helpers, update manifest/test permissions and engine — files: `plugin/src/session.ts`, `plugin/src/editor.test.ts`, `plugin/public/exo-manifest.json`, `plugin/src/manifest.test.ts` — verify: `npm test`, `npm run typecheck`.
- [x] T3 Add image encoder and export orchestrator with injected renderer/encoder tests — files: `plugin/src/export/imageEncode.ts`, `plugin/src/export/imageEncode.test.ts`, `plugin/src/export/exportMaterial.ts`, `plugin/src/export/exportMaterial.test.ts` — verify: `npm test`.
- [x] T4 Add WebGPU full-resolution export renderer with readback — files: `plugin/src/webgpu/mapExporter.ts`, `plugin/src/webgpu/mapExporter.test.ts` — verify: `npm test`, `npm run typecheck`, `npm run lint`.
- [x] T5 Add ExportPanel, wire session writer/workspace into App, tests and styles — files: `plugin/src/components/ExportPanel.tsx`, `plugin/src/components/ExportPanel.test.tsx`, `plugin/src/components/MaterialEditorApp.tsx`, `plugin/src/components/MaterialEditorApp.test.tsx`, `plugin/src/styles.css` — verify: `npm test`.
- [x] T6 Run full checks/build and deploy smoke — files: none — verify: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build --workspace plugin`; push + workflow + `curl`.

Progress note (2026-12-15): implementation and automated verification complete (`npm test` 22 files / 123 tests, `npm run typecheck`, `npm run lint`, `npm run build --workspace plugin`). Pushed commit `239163e`; Pages run 49658263358 succeeded; deployed manifest has `workspace:files` + `engines.exo >=0.14.0` and pages/assets return 200.
