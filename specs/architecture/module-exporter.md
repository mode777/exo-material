# Module: Exporter
Purpose: Render, encode and write PBR map files into the sibling export folder | Code: `plugin/src/export/`, `plugin/src/webgpu/mapExporter.ts`

## Responsibilities
- `exportPaths.ts`: resolution pixel sizes (1k=1024, 2k=2048, 4k=4096), sibling export folder derivation from `*.material.json`, map suffixes (`diff`, `nor_gl`, `rough`, `metal`, `ao`, `disp`) and file paths.
- `WebGpuExportRenderer` (`mapExporter.ts`): headless WebGPU device evaluating a preview plan at export resolution, copying the selected output texture to a 256-byte-aligned readback buffer and returning packed RGBA `Uint8ClampedArray` pixels; loads workspace sources for image/material nodes; disposes all resources.
- `encodePixels` (`imageEncode.ts`): encodes RGBA pixels via `OffscreenCanvas` (or `HTMLCanvasElement`) 2D `putImageData` + PNG/JPEG blob, with JPG quality clamped to 0..1.
- `exportMaterialProject`: validates the graph, blocks on errors, iterates configured `map-output` maps in PBR order, renders/encodes/writes each file via `ExportWorkspaceWriter`, returns folder + file metadata or first actionable error.
- `ExportPanel`: sidebar export button, target-folder hint, success/error status; disposes the export renderer.

## Interface
- `exportMaterialProject({ project, projectPath, workspace, writer, renderer, encodeImage }) → Promise<{ ok: true; folder; files } | { ok: false; error }>`.
- `ExportWorkspaceWriter`: `ensureDirectory(path)` and `writeFile(path, content)` implemented by session over SDK `mkdir`/`writeFile` with `capabilities.workspaceFiles` checks.
- `WebGpuExportRenderer.create({ gpu? })`; `renderMapPixels(project, outputNodeId, resolution, workspace) → Promise<{ ok: true; width; height; pixels } | { ok: false; error }>`; `dispose()`.
- `packAlignedRows(mapped, width, height, alignedBytesPerRow) → Uint8ClampedArray`.

## Relevant details (optional)
- Export folder example: `/materials/rock.material.json` → `/materials/rock`; filenames `<base>_<suffix>_<resolution>.<format>`.
- Manifest declares `workspace:files` and `engines.exo >= 0.14.0`; writes use workspace files without opening tabs or dirtying the material project.
- Existing files are overwritten (workspace upsert); writes can fail with capability/permission/quota/conflict errors surfaced by the panel.
- Tests: `exportPaths.test.ts`, `exportMaterial.test.ts`, `imageEncode.test.ts`, `mapExporter.test.ts`, `ExportPanel.test.tsx`.
- `metadata.json` export is stage 07; full-resolution WebGPU rendering and image encoding are not exercised in headless tests beyond mocks/setup failure paths.

## Dependencies (optional)
- Uses: Node graph validation, WebGPU preview plan/shader/source modules, Exo workspace file operations, browser canvas encoding
- Used by: Editor UI

## Decisions (optional)
| Date | Decision | Why | Alternatives | Status |
|---|---|---|---|---|
| 2026-12-15 | Write exports to sibling folder via `workspace:files` | Keeps workspace-native files without document tabs or dirty state | Browser downloads, plugin-managed library | active |
| 2026-12-15 | Metadata mirrors `ref/metadata.json` structure | Compatible with Poly Haven-style consumers | Own minimal schema | active |
| 2026-12-15 | 256-byte aligned readback + canvas PNG/JPEG encoding | Browser-native encoding without extra image libraries; handles WebGPU row padding | Custom PNG/JPEG encoders, canvas WebGPU toBlob | active |
