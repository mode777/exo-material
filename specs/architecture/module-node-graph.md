# Module: Node graph
Purpose: Material graph schema, catalog, mutations and structural validation | Code: `plugin/src/graph/`

## Responsibilities
- Own project schema v1 (`schemaVersion`, `nodes` with `id`/`type`/`x`/`y`/`params`, `connections` with `id`/`from`/`to`, `exportSettings` with `resolution`/`format`/`jpgQuality`).
- Catalog node types: generators (`noise`, `voronoi`, `gradient`, `checker`), inputs (`image`, `material`), filter/blend/ramp (`blur`, `mix`, `color-ramp`), math/channel (`math`, `channel-split`, `channel-merge`) and `map-output` for `baseColor`/`normal`/`roughness`/`metalness`/`ao`/`height`.
- Parse/serialize project JSON and provide immutable graph mutations (add/remove/move node, update params, add/remove connection, update export settings).
- Validate schema, node ids/types/params/positions, map output uniqueness, connection endpoints/port kinds, duplicate/multiple connections, required inputs, cycles, configured map outputs and export settings.
- Material Input exposes `diffuse`/`normal`/`roughness`/`metalness`/`ao`/`height`; workspace metadata resolution and packed ARM channel mapping (R=AO, G=Roughness, B=Metalness) live in `plugin/src/webgpu/workspaceSources.ts` and are consumed by the preview renderer.

## Interface
- `parseProjectText(text) → { ok: true; project } | { ok: false; error }`; empty text yields an empty v1 project with default export settings `{ resolution: '2k', format: 'jpg', jpgQuality: 0.9 }`. `serializeProject(project) → string` (2-space JSON + newline).
- Mutations: `addNode`, `removeNode` (also removes attached connections), `moveNode`, `updateNodeParams`, `removeConnection`, `updateExportSettings`; `addConnection(project, from, to) → { ok: true; project; connection } | { ok: false; error }`.
- Validation: `validateProject(project) → ValidationIssue[]` (`severity`, `code`, `message`, optional `nodeId`/`connectionId`); helpers `portConnectionError`, `wouldCreateCycle`, `checkNewConnection`.
- Catalog helpers: `NODE_DEFINITIONS`, `getNodeDefinition`, `defaultParams`, `findPort`, `PBR_MAPS`, `MAP_OUTPUT_KINDS`, `expectedOutputKind`.

## Relevant details (optional)
- Port data kinds are `color`, `gray` and `normal`; connections require matching kinds. `map-output` input kind is `any` and is checked against the node's `map` parameter (baseColor → color, normal → normal, roughness/metalness/ao/height → gray).
- Optional ports: `math.b` and `channel-merge.a`. Validation error codes include `invalid-schema-version`, `invalid-export-settings`, `duplicate-node-id`, `unknown-node-type`, `invalid-node-position`, `invalid-param`, `duplicate-map-output`, `missing-map-output`, `duplicate-connection-id`, `duplicate-connection`, `invalid-connection`, `missing-required-input`, `multiple-input-connections`, `cycle`.
- Tests: `plugin/src/graph/catalog.test.ts`, `project.test.ts`, `validate.test.ts`.
- Material Input resolution: workspace folder → map/channel handles; errors surfaced to UI (stage 04, TBD).
- Graph lowering/compilation into WebGPU work is TBD (stage 03).

## Dependencies (optional)
- Uses: Exo workspace reads via session (`workspace:read`)
- Used by: Editor UI, WebGPU renderer (later), Exporter (later)

## Decisions (optional)
| Date | Decision | Why | Alternatives | Status |
|---|---|---|---|---|
| 2026-12-15 | Material Input loads a workspace folder with Poly Haven-style `metadata.json` | Reuses reference metadata structure and real material folders | Arbitrary image folder or exported-only packages | active |
| 2026-12-15 | Schema v1 with absolute node `x`/`y` and `schemaVersion` | Simple deterministic persistence and future migration point | Nested layout/normalized coordinates | active |
| 2026-12-15 | Port kinds `color`/`gray`/`normal` + `map-output` `any` input checked by map type | Structural validation without conversion-node explosion | Untyped image ports, explicit conversion nodes | active |
| 2026-12-15 | Default export settings 2k / jpg / quality 0.9 | Matches reference metadata selection and requirement default | Fixed PNG/2k | active |
