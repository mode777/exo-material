# Module: Exporter
Purpose: Encode and write exported maps and metadata into the sibling export folder | Code: `TBD`

## Responsibilities
- Encode rendered map outputs as PNG or JPG at selected 1k/2k/4k square resolution with JPG quality control.
- Write map files and `metadata.json` into the chosen sibling export folder via `workspace:files`.
- Generate `metadata.json` compatible with `ref/metadata.json`: `schemaVersion`, `generator`, `source`, `selection` and `files` entries for exported maps.

## Interface
- Export request (graph, map outputs, resolution, format/quality, destination folder) → written files + metadata; errors (`permission-denied`, `conflict`, `quota-exceeded`, etc.) surfaced to UI.
- Workspace writes must not open editor tabs or mark the material project dirty.

## Relevant details (optional)
- Reference `ref/metadata.json` uses per-map `file`, `format`, `resolution`, `size`, `url` and `md5`; exact local-export URL/checksum conventions are TBD.
- Export destination defaults to a sibling folder of the material project; exact naming is TBD.

## Dependencies (optional)
- Uses: Node graph, WebGPU renderer, Exo workspace file operations
- Used by: Editor UI

## Decisions (optional)
| Date | Decision | Why | Alternatives | Status |
|---|---|---|---|---|
| 2026-12-15 | Write exports to sibling folder via `workspace:files` | Keeps workspace-native files without document tabs or dirty state | Browser downloads, plugin-managed library | active |
| 2026-12-15 | Metadata mirrors `ref/metadata.json` structure | Compatible with Poly Haven-style consumers | Own minimal schema | active |
