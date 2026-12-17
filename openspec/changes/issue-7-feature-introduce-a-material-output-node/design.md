# Design

## Context

See `proposal.md` for motivation and `specs/material-editor/spec.md` for required behavior.

The v1 graph model stores nodes and connections with static `NodeDefinition` ports (`plugin/src/graph/types.ts`, `catalog.ts`). Today the `map-output` node has one `any` input plus a `map` select parameter, and `validate.ts`, `graphPlan.ts`, `pbrPlan.ts`, and `exportMaterial.ts` all special-case nodes of type `map-output` to discover the selected PBR map. `MapPreviewPanel` keys map selection by output node id. Blank project content is parsed through `createEmptyProject()`.

Validation already enforces required inputs generically (`schemaVersion` remains 1), and preview/export renderers already carry solid fallback textures and a fallback color scheme for missing PBR sphere maps: flat normal `(128,128,255)`, mid-gray roughness `(128,128,128)`, black metalness, white AO.

## Goals / Non-Goals

**Goals:**

- Replace `map-output` with a single `material-output` node whose typed ports map one-to-one to `PbrMap` keys.
- Make validation, 2D preview, PBR sphere preview, and export derive map slots from the Material Output node without per-node map parameters.
- Give unconnected optional map slots consistent, deterministic defaults across sphere preview and export while keeping Base Color / Diffuse required.
- Add a default Material Output node only when creating a new/blank project, without mutating loaded projects.

**Non-Goals:**

- Migrating, rewriting, or silently converting projects that contain legacy `map-output` nodes.
- Changing project schema v1, export file names/suffixes, resolution/format settings, or `metadata.json` structure.
- Making default map values user-configurable or adding new node types/parameters.
- Changing SDK, manifest permissions, workspace reads, or the WebGPU-only rendering model.

## Decisions

### Model the Material Output node with concrete typed ports

Add one catalog definition:

- `type: 'material-output'`, `label: 'Material Output'`, `category: 'output'`.
- Inputs use the `PbrMap` keys as port ids so ports, labels, map ordering, export suffixes, and metadata keys share one mapping:
  - `baseColor` — `PBR_MAP_LABELS.baseColor`, kind `color`, required.
  - `normal` — kind `normal`, `optional: true`.
  - `roughness`, `metalness`, `ao`, `height` — kind `gray`, `optional: true`.
- No outputs and no params.

Remove the `map-output` definition from `NODE_DEFINITIONS` and remove the `map-output`-specific branch from `portConnectionError` in `validate.ts`. Type compatibility then follows the existing generic port-kind checks (`color`/`gray`/`normal`), so connecting a color source to Normal is rejected naturally and a Material Input node's `diffuse`/`normal`/`roughness` outputs connect directly. Existing `NodeCard`/`GraphEditor` rendering already renders multiple typed input ports and marks optional ports, so no special card UI is needed.

Keeping `expectedOutputKind`/`MAP_OUTPUT_KINDS` is useful for shared map metadata and tests, but it no longer powers a select parameter.

Alternative considered: keep `map-output` alongside the new node and allow multiple outputs with conflict resolution. Rejected because the clarified direction is that Material Output replaces Map Output with no migration.

### Validate exactly one Material Output and require Base Color / Diffuse

In `validateProject`:

- Count nodes whose type is `material-output`.
- Zero yields `missing-material-output` (`Graph has no Material Output node.`); more than one yields `duplicate-material-output` naming the duplicate node. Both are errors that block preview/export.
- Remove `mapOutputCount`, `mapOutputs`, and `duplicate-map-output` handling.
- The generic required-input pass already flags an unconnected `baseColor` port (`missing-required-input`) because it is not optional; optional map ports stay unconnected without error.

Legacy `map-output` nodes remain parseable JSON because unknown node types are only rejected by validation, so `parseProjectText` preserves the file content and `validateProject` reports `unknown-node-type` for each legacy node. This implements "replace, no migration" without breaking file parsing or dirty-buffer rules.

### Create the default Material Output only for new projects

`createEmptyProject()` returns a schema v1 project whose `nodes` contain one `material-output` node with default params and a fixed position in the graph canvas. Blank/whitespace project text uses `createEmptyProject()`. Parsing JSON for an existing saved project keeps its `nodes` array unchanged, so projects without an output report validation errors instead of being mutated. Loading a blank project does not itself force a dirty transition; the default node is serialized with the user's first edit/save through the normal `updateProject` path (preview/export validation still reports the unconnected required Base Color until the user connects it).

### Address output maps by `PbrMap` key throughout preview and export

Because validation requires exactly one Material Output node, planning and rendering can address a map by its `PbrMap` key instead of an output node id:

- In `graphPlan.ts`, replace `getPreviewMapOutputs` semantics with options derived from the Material Output node's connected input ports in `PBR_MAPS` order (used by `MapPreviewPanel` to populate the selector with `{ map, label }` options). Add a helper to resolve the Material Output node and the incoming connection for a given `PbrMap`.
- Change `buildPreviewPlan` to accept a `PbrMap` (resolving the unique Material Output node after validation) and look up the connection targeting the corresponding port. Update `PreviewPlan` so a connected map has steps and an output texture key, while an unconnected optional map can be represented as a default-only plan.
- Update `WebGpuPreviewRenderer.renderProject`, `WebGpuExportRenderer.renderMapPixels`, and the export `MapPixelRenderer` contract to take the map key instead of an output node id. `MapPreviewPanel` selection state becomes the selected `PbrMap` (defaulting to the first connected map in PBR order) and shows the hint when no map port is connected and no valid Material Output exists. `PbrSpherePanel`/`renderSphere` keep their project-only entry point.

Alternative considered: keep `outputNodeId` and pass both node id and map port id. Rejected because the single-output-node invariant makes the node id redundant and the map key alone is stable across node renames/deletions.

### Centralize default map values and apply them to preview, sphere, and export

Define shared constant default RGBA values in the graph catalog (or a small sibling module) and use them everywhere a map slot is absent:

| Map | Default value | RGBA |
| --- | --- | --- |
| Normal | flat tangent-space normal | `(128, 128, 255, 255)` |
| Roughness | mid-gray | `(128, 128, 128, 255)` |
| Metalness | black | `(0, 0, 0, 255)` |
| AO | white | `(255, 255, 255, 255)` |
| Height | mid-gray | `(128, 128, 128, 255)` |

- **Sphere preview:** `buildSpherePlan` uses connected Material Output maps (`baseColor`, `normal`, `roughness`, `metalness`, `ao`) and deduplicates steps as today; unconnected optional maps are omitted from `plan.maps` so the renderer uses its existing solid fallback views, updated to derive from the shared constants. Because validation requires Base Color / Diffuse, a valid graph always has a Base Color map.
- **2D preview:** only connected map ports are offered in the selector and rendered from graph steps; defaults are not offered as 2D preview entries.
- **Export:** `exportMaterialProject` iterates `PBR_MAPS` in order and requests pixels for every map slot. Connected slots render their graph; unconnected optional slots render a solid image filled with the shared default RGBA at the requested resolution. `WebGpuExportRenderer` produces those pixels (without graph passes) for default-only plans. File paths use the existing `getMapExportPath` naming and `metadata.json` records all six map entries using the existing `buildMaterialMetadata` structure.

Alternative considered: export only connected maps. Rejected because the clarified requirement says unconnected optional map types use a sensible default, and a material output node defines the complete PBR slot set.

### Keep UI and schema changes minimal

`GraphEditor`/`NodeCard` need no structural changes beyond the new catalog definition; optional ports already display "(optional)". `MaterialEditorApp` continues to parse/serialize through existing helpers. No manifest, SDK, workspace permission, or schema field changes are required.

## Risks / Trade-offs

- [Legacy projects with `map-output` nodes become invalid] → Accepted per the clarified "no migration" direction; validation reports the unsupported node type with an actionable message, and the user can delete it and add a Material Output node manually.
- [Default maps exported for unconnected ports change export file counts] → Required so a material with only Base Color still produces a complete PBR set; file names, suffixes, resolution/format, and `metadata.json` structure remain compatible with `ref/metadata.json`.
- [Default values differ between sphere renderer and export] → Centralize the default RGBA constants and use them for both sphere fallback textures and export default pixels.
- [Blank projects have an output node whose required input is unconnected] → Validation surfaces the missing Base Color / Diffuse input clearly and blocks preview/export until the user connects a map, matching existing validation behavior.
- [Removing `any`-port handling could affect future node types] → Only the legacy `map-output` used an `any` input; keep generic connection checks intact for the typed catalog, and reintroduce a typed mechanism if a future node needs `any`.

## Migration Plan

No data migration. This is a breaking catalog replacement: existing graphs using `map-output` remain untouched on disk and fail validation until manually updated. Rollback is reverting the catalog/validation/preview/export changes; project files stay schema v1 in either direction.
