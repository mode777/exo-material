# Change: metadata-export
Status: synced
Created: 2026-12-15
Parent: change-material-editor

## 1. Proposal
Stage 06 writes exported map files; downstream consumers also need a Poly Haven-style `metadata.json`. Stage 07 generates MD5 hashes and metadata matching the reference structure in `ref/metadata.json`, writes `metadata.json` alongside the maps in the sibling export folder, updates the export panel, and verifies the full material workflow end to end.

## 2. Goals & Non-Goals
- Goals:
  - Add a pure MD5 hex implementation for exported file bytes with known-vector tests.
  - Add metadata builder producing `{ schemaVersion: 1, generator, savedAt, source, selection: { format, resolution, folder, maps }, asset, files }` compatible with `ref/metadata.json`: per-map entries include key/label/file/format/resolution/size/url/md5; `files[map][resolution][format]` contains `{ size, url, md5 }`.
  - Extend `exportMaterialProject` to collect encoded map bytes hashes, build metadata and write `<exportFolder>/metadata.json` via workspace files after maps; return metadata path; failure surfaces actionable error.
  - Update `ExportPanel` success message and tests; add end-to-end export orchestration test verifying maps + metadata output in one flow.
- Non-goals:
  - Poly Haven remote source fields (api/site/license/attribution), thumbnails, image dimensions/EXIF, or metadata import.
  - Re-export preserving unknown metadata fields; metadata schema version migration.

## 3. Added / Changed / Removed Requirements
No requirement text changes. Delivers `MAT-EXPORT-METADATA` and completes the end-to-end export workflow (`MAT-EXPORT-MAPS`, `MAT-EXPORT-WORKSPACE`).

## 4. Architecture Changes
- `plugin/src/export/metadata.ts`: `md5Hex(bytes: Uint8Array): string`; `buildMaterialMetadata({ projectPath, resolution, format, maps, savedAt? }) → MaterialMetadataDocument`.
- `exportMaterial.ts`: accumulate encoded bytes/paths per map; build metadata with deterministic generated fields (`generator: { name: 'Exo Material', pluginId: 'com.mode777.exomaterial', version: '0.1.0' }`, `source.provider: 'Exo Material'`, `asset` name from export base name); serialize pretty JSON and write `metadata.json` in export folder; result gains `metadataPath`.
- `ExportPanel`: success message mentions maps + `metadata.json`; still does not touch project session/dirty state.
- Tests: `metadata.test.ts` (MD5 vectors, metadata shape/reference parity), updated `exportMaterial.test.ts` (files + metadata writes and metadata failure), updated `ExportPanel.test.tsx`, full suite/build/deploy smoke.

## 5. Risks & Mitigations
| Risk | Mitigation |
|---|---|
| MD5 implementation errors | Test standard MD5 vectors (`""`, `"a"`, `"abc"`, `"hello"`) against known digests |
| Metadata shape drift from `ref/metadata.json` | Build explicit typed structure and test required top-level/nested fields and sizes/hashes against encoded bytes |
| Partial export if metadata write fails | Surface error naming `metadata.json`; maps already written remain in folder |
| Timestamp non-determinism in tests | Inject `savedAt` option; default `new Date().toISOString()` in production |

## 6. Acceptance Criteria & Validation
- [x] AC1 `MAT-EXPORT-METADATA`: metadata document has schemaVersion/generator/savedAt/source/selection/asset/files with reference-compatible map/file entries, correct sizes and MD5 hashes — validate: `plugin/src/export/metadata.test.ts`.
- [x] AC2 End-to-end export: `exportMaterialProject` writes all configured map files then `metadata.json` in sibling folder with matching file references, hashes and settings; returns metadata path; blocks invalid graphs; metadata write failure surfaced — validate: `plugin/src/export/exportMaterial.test.ts`.
- [x] AC3 UI: ExportPanel success message reports maps + `metadata.json`; errors still displayed; session not dirtied — validate: `ExportPanel.test.tsx`, `MaterialEditorApp.test.tsx`.
- [x] AC4 Full checks: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build --workspace plugin` pass.
- [x] AC5 Deployed smoke: pushed `main` triggers successful Pages workflow and deployed manifest/pages/assets return 200 — validate: workflow run + `curl`.

## 7. Questions & Decisions
- [x] Q1: Metadata map keys → reuse canonical PBR map keys (`baseColor`, `normal`, `roughness`, `metalness`, `ao`, `height`) in `selection.maps` and `files`; why: consistent with project map outputs and exported filenames while matching reference nested shape.
- [x] Q2: Local URL field → exported workspace file path (same as `url`); `file` is the basename; `folder` is export folder path; why: no remote host for generated maps, all references resolve inside the workspace.
- [x] Q3: MD5 → pure TypeScript implementation over encoded bytes; why: browser SubtleCrypto lacks MD5 and reference metadata uses `md5` fields.
- [x] Q4: Metadata written automatically as part of `exportMaterialProject` after all map writes; why: one-click export produces a complete package and keeps metadata consistent with bytes/hashes.
- [x] Q5: generator/source/asset identity → `Exo Material` / `com.mode777.exomaterial` / version `0.1.0`, asset name from export base name; why: honest generated-material provenance.

## 8. Implementation Plan
- [x] T1 Add MD5 + metadata builder and tests — files: `plugin/src/export/metadata.ts`, `plugin/src/export/metadata.test.ts` — verify: `npm test --workspace plugin -- src/export/metadata.test.ts`.
- [x] T2 Integrate metadata writing into export orchestrator and update tests — files: `plugin/src/export/exportMaterial.ts`, `plugin/src/export/exportMaterial.test.ts` — verify: `npm test --workspace plugin -- src/export/exportMaterial.test.ts`.
- [x] T3 Update ExportPanel message and tests; add end-to-end workflow coverage — files: `plugin/src/components/ExportPanel.tsx`, `plugin/src/components/ExportPanel.test.tsx`, `plugin/src/components/MaterialEditorApp.test.tsx` — verify: `npm test`.
- [x] T4 Run full checks/build and deploy smoke — files: none — verify: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build --workspace plugin`; push + workflow + `curl`.
- [x] T5 Sync final stage, archive roadmap folder, retrospective — files: specs/changes archive — verify: stage/index status synced + archive path exists.

Progress note (2026-12-15): implementation and automated verification complete (`npm test` 23 files / 128 tests, `npm run typecheck`, `npm run lint`, `npm run build --workspace plugin`). Pushed commit `309f942`; Pages run 49661949138 succeeded and deployed manifest/pages/assets return 200. Final sync archived the roadmap folder; retro found no qualifying memory lesson.
