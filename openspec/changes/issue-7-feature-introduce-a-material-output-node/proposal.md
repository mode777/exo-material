# Proposal

## Why

Authoring a full PBR material currently requires adding a separate Map Output node for every map, each with its own selector. A single Material Output node with one typed input per PBR map type matches familiar material-graph editors and makes a material's outputs visible in one place.

## What Changes

- **BREAKING** Replace the `map-output` node type with a `material-output` node ("Material Output") that has one typed input port per PBR map: Base Color / Diffuse (`color`, required), Normal (OpenGL) (`normal`), Roughness (`gray`), Metalness (`gray`), AO (`gray`), and Height / Displacement (`gray`).
- Remove `map-output` from the node catalog. Existing saved projects that still contain `map-output` nodes are not migrated and fail validation as unsupported nodes.
- Require exactly one Material Output node per graph: validation reports missing or duplicate Material Output nodes, missing required Base Color / Diffuse input, and incompatible port connections.
- Include a Material Output node by default in newly created/blank projects. Existing saved projects without one are left unchanged and report a validation error until the user adds one.
- Drive 2D map preview, the PBR sphere preview, and map export from the Material Output node's input ports instead of per-node map selectors.
- Fill unconnected optional map inputs with sensible constant defaults (flat normal, mid-gray roughness and height, black metalness, white AO) for PBR sphere preview and export. Export still writes all six PBR map slots in PBR order with unchanged file naming and `metadata.json` structure.
- Keep the 2D preview selector limited to the map ports connected on the Material Output node, in PBR order.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `material-editor`: Replace single-map output nodes with one multi-input Material Output node, auto-add it to new projects, and update validation, preview, and export behavior accordingly.

## Impact

Affected code is in the node catalog and project/validation logic (`plugin/src/graph/`), preview/sphere planning and rendering plus export (`plugin/src/webgpu/`, `plugin/src/export/`), and the map preview UI (`plugin/src/components/`), along with their existing tests. Project schema v1 remains unchanged; no SDK, manifest, permission, or metadata-format changes are required. No migration is provided for existing `map-output` nodes. Non-goals include migrating legacy projects, adding configurable default values, changing export file naming or metadata layout, or auto-mutating existing saved projects.
