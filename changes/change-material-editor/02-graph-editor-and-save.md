# Change: graph-editor-and-save
Status: synced
Created: 2026-12-15
Parent: change-material-editor

## 1. Proposal
Stage 01 delivers a working Exo plugin shell with a temporary raw-JSON project textarea. Stage 02 replaces that placeholder with the v1 material node graph: a typed node catalog, graph model and validation, a React/SVG node editor for adding/connecting/editing/deleting nodes, persistent export settings, and round-trip save/reload of `*.material.json`.

## 2. Goals & Non-Goals
- Goals:
  - Define project schema v1 (`schemaVersion`, `nodes`, `connections`, `exportSettings`) and pure parse/serialize/mutation helpers.
  - Provide the v1 node catalog: procedural generators (`noise`, `voronoi`, `gradient`, `checker`), image input, Material Input, filters/blends/color ramp (`blur`, `mix`, `color-ramp`), math/channel nodes (`math`, `channel-split`, `channel-merge`) and map output (`map-output` for baseColor, normal, roughness, metalness, ao, height).
  - Validate graph structure: known types/ports, unique ids, connection endpoint/port kind compatibility, duplicate connections, cycles, duplicate map outputs, required inputs and at least one configured map output.
  - Node editor UI: add/delete nodes, drag nodes, connect output→input ports, delete connections, edit node parameters and export settings; right-side status panel with validation, connections and WebGPU probe.
  - Parse loaded project JSON into the editor and serialize graph edits into the Exo save lifecycle; invalid project JSON shows an actionable error without overwriting the file.
  - Cover the model, validation and key UI interactions with Vitest (+ jsdom/React tests).
- Non-goals:
  - WebGPU shader graph evaluation and map/PBR previews (stage 03/05).
  - Loading image/material source files from the workspace (stage 04).
  - Export writing and `metadata.json` (stage 06/07).
  - Auto-layout, undo/redo, zoom/pan transforms, copy/paste.

## 3. Added / Changed / Removed Requirements
No requirement text changes. Delivers the full graph persistence for `MAT-SAVE`, graph display for `MAT-OPEN`, node catalog for `MAT-NODES`, structural validation for `MAT-GRAPH-VALIDATE`, and persists settings for `MAT-EXPORT-SETTINGS`.

## 4. Architecture Changes
- Node graph module (`plugin/src/graph/`): pure TypeScript types, catalog, project serialization/mutations and validation shared by UI, renderer and exporter.
- Project schema v1:
  ```json
  {
    "schemaVersion": 1,
    "nodes": [
      { "id": "node-1", "type": "noise", "x": 80, "y": 80, "params": { "scale": 8, "octaves": 4, "seed": 0 } }
    ],
    "connections": [
      {
        "id": "connection-1",
        "from": { "nodeId": "node-1", "portId": "out" },
        "to": { "nodeId": "node-2", "portId": "in" }
      }
    ],
    "exportSettings": { "resolution": "2k", "format": "jpg", "jpgQuality": 0.9 }
  }
  ```
- Port data kinds are `color`, `gray` and `normal`; connections require matching kinds. `map-output` has an `any` input and validates its incoming map kind against its `map` parameter (`baseColor` → color, `normal` → normal, roughness/metalness/ao/height → gray). `material-input` statically exposes `diffuse` (color), `normal` (normal), `roughness`/`metalness`/`ao`/`height` (gray); metadata-driven loading is stage 04.
- Validation returns issues with `severity` (`error`/`warning`), `code`, optional node/connection ids and message; errors block future export. Empty graph/no map output is an error; optional ports (`math.b`, `channel-merge.a`) may stay unconnected.
- Editor UI: custom React HTML node cards over an SVG wire layer, with shared layout constants for port coordinates; no external node-graph library. `MaterialEditorApp` replaces the raw-JSON textarea with the graph editor; mutations serialise the project and call `session.setContent`; load/external reload reparses content. Right-side panel hosts validation issues, connections list, export settings and the existing WebGPU probe.
- Session unchanged; its document lifecycle remains the single source of save/dirty/conflict behaviour.

## 5. Risks & Mitigations
| Risk | Mitigation |
|---|---|
| Schema coupling between editor, future renderer and exporter | Keep schema/model/catalog in pure modules under `plugin/src/graph/`; add round-trip and validation tests |
| Wire endpoints drift from node DOM layout | Share layout constants between node cards and wire coordinate calculations; keep node layout fixed-size |
| Invalid project file becomes unopenable | Show parse error and keep original content untouched; never auto-save invalid content |
| Large graph drag/ wiring performance | Commit drag position on pointer-up only; compute wires from model with trivial layout math |
| UI regressions without manual Exo access | Add jsdom + React component interaction tests for add/connect/delete/params/export settings |

## 6. Acceptance Criteria & Validation
- [x] AC1 `MAT-SAVE`/`MAT-OPEN`: schema v1 project parse/serialize round-trips nodes, positions, params, connections and export settings; saving via session persists exact graph and reloads it — validate: Vitest model round-trip tests + session reload test.
- [x] AC2 `MAT-NODES`: catalog contains procedural generators, image input, Material Input, filter/blend/color-ramp, math/channel nodes and PBR `map-output` map choices with typed ports and default params — validate: `plugin/src/graph/catalog.test.ts`.
- [x] AC3 `MAT-GRAPH-VALIDATE`: invalid JSON/schema, unknown node types/ports, duplicate ids, mismatched port kinds, duplicate connections, cycles, duplicate map outputs, unconnected required inputs and missing map output are reported; connection helper rejects incompatible/cyclic links — validate: `plugin/src/graph/validate.test.ts` + `project.test.ts`.
- [x] AC4 Editor UI: replacing raw JSON placeholder, users can add/drag/delete nodes, edit params/export settings, connect output→input ports, remove connections; validation issues render; edits mark dirty via session — validate: jsdom React tests in `plugin/src/components/` + existing session tests.
- [x] AC5 Build and checks: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build --workspace plugin` pass; production assets stay under `/exo-material/` — validate: run commands fresh.
- [x] AC6 Deployed smoke: pushed `main` triggers successful Pages workflow and deployed manifest/pages/assets return 200 — validate: workflow run + `curl` (external push approved earlier).

## 7. Questions & Decisions
- [x] Q1: Node editor implementation → custom React HTML nodes + SVG wires, no graph library; why: minimal dependencies, full theme token control, enough for v1 graph interactions.
- [x] Q2: Project schema v1 → `schemaVersion`/`nodes`/`connections`/`exportSettings` with absolute node `x`/`y`; why: simple stable persistence, versionable later.
- [x] Q3: Catalog kinds/ports → `color`/`gray`/`normal` with `map-output` `any` input checked against `map` param; why: meaningful connection validation without conversion node explosion.
- [x] Q4: Material Input outputs now → static PBR map outputs, metadata resolution deferred to stage 04; why: keeps stage 02 structural and stage 04 responsible for workspace loading.
- [x] Q5: Default export settings → resolution `2k`, format `jpg`, `jpgQuality` 0.9; why: matches reference metadata default and baseline 2k default.

## 8. Implementation Plan
- [x] T1 Add graph types and node catalog — files: `plugin/src/graph/types.ts`, `plugin/src/graph/catalog.ts`, `plugin/src/graph/catalog.test.ts` — verify: `npm test --workspace plugin -- src/graph/catalog.test.ts`.
- [x] T2 Add project schema parse/serialize and graph mutations — files: `plugin/src/graph/project.ts`, `plugin/src/graph/project.test.ts` — verify: `npm test --workspace plugin -- src/graph/project.test.ts`.
- [x] T3 Add graph validation — files: `plugin/src/graph/validate.ts`, `plugin/src/graph/validate.test.ts` — verify: `npm test --workspace plugin -- src/graph/validate.test.ts`.
- [x] T4 Add jsdom/React test deps and build graph editor components — files: `plugin/package.json`, `plugin/vitest.config.ts`, `plugin/src/components/GraphEditor.tsx`, `plugin/src/components/NodeCard.tsx`, `plugin/src/components/ExportSettingsPanel.tsx`, `plugin/src/components/ValidationPanel.tsx`, `plugin/src/styles.css` — verify: `npm run build --workspace plugin`, `npm run typecheck`, `npm run lint`.
- [x] T5 Replace raw JSON placeholder in `MaterialEditorApp` with graph editor bound to session load/save — files: `plugin/src/components/MaterialEditorApp.tsx`, `plugin/src/components/GraphEditor.tsx` — verify: `npm test`, component interaction tests.
- [x] T6 Add component interaction tests for add/connect/reject/delete/params/export/save + invalid JSON handling — files: `plugin/src/components/MaterialEditorApp.test.tsx`, `plugin/vitest.config.ts` — verify: `npm test`.
- [x] T7 Run full checks/build and deploy smoke — files: none (verification) — verify: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build --workspace plugin`; push/deploy workflow + `curl` deployed assets.

Progress note (2026-12-15): implementation and automated verification complete (`npm test` 9 files / 66 tests, `npm run typecheck`, `npm run lint`, `npm run build --workspace plugin`). Pushed commit `3af9485`; Pages run 49646653606 succeeded and deployed manifest/editor/assets return 200 with CORS.
