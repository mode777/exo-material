# Module: Node graph
Purpose: Material graph data model, node catalog, validation and Material Input resolution | Code: `TBD`

## Responsibilities
- Hold nodes, typed ports, connections, node parameters, preview/output selection and export settings; serialize to and from `*.material.json`.
- Provide node types: procedural generators (noise, Voronoi, gradients, patterns), image inputs, Material Input, filters/blends/color ramps, math/channel operations and PBR map outputs.
- Resolve Material Input nodes from a workspace material folder containing `metadata.json` and map images; expose the full map stack and individual maps/channels as image outputs.
- Validate required outputs, compatible connections and missing source files before rendering/export.

## Interface
- Graph operations (add/remove/connect/edit node, load/save project) and validation results: TBD exact signatures.
- Material Input resolution: workspace folder → map stack + individual map/channel image handles; errors: missing/invalid `metadata.json` or unreadable images surfaced to UI.

## Relevant details (optional)
- Node graph is lowered/compiled into WebGPU work by the renderer; lowering boundary is TBD.
- Project schema versioning/version migration is TBD.

## Dependencies (optional)
- Uses: Exo workspace file reads
- Used by: Editor UI, WebGPU renderer, Exporter

## Decisions (optional)
| Date | Decision | Why | Alternatives | Status |
|---|---|---|---|---|
| 2026-12-15 | Material Input loads a workspace folder with Poly Haven-style `metadata.json` | Reuses reference metadata structure and real material folders | Arbitrary image folder or exported-only packages | active |
