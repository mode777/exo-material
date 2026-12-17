# Proposal

## Why

Exo Material is expected to grow many more node types, but today the framework owns the node catalog and hardcodes individual node types across validation, planning, shader generation, workspace source resolution, previews, export, and UI. Adding a node requires editing the framework in several places, and the framework depends on node-specific knowledge. This change inverts that dependency so nodes are self-registering extensions that depend on stable framework contracts, while the framework never depends on or hardcodes built-in nodes.

## What Changes

- Establish a one-way dependency boundary: nodes depend on framework contracts and generic utilities; framework modules do not import node modules and do not hardcode built-in node type IDs.
- Introduce a framework node registry and extension contract that nodes use to self-register their definitions and behavior (catalog metadata, validation metadata, shader/uniform generation, workspace source resolution, and output-node capabilities).
- Move every existing node type—including Noise, Voronoi, Gradient, Checker, Image Input, Material Input, Blur, Mix, Color Ramp, Math, Channel Split, Channel Merge, and Material Output—into a dedicated node bundle under `plugin/src/nodes/`.
- Compile the node bundle into a separate Vite-emitted chunk that ships inside the plugin and is loaded on startup before project parsing, validation, editing, previewing, or export.
- Express current Material Output special rules (exactly one output node, default output on blank projects, required Base Color / Diffuse input, ordered PBR map slots, labels, default pixels, export suffixes, and PBR channel roles) as generic node capabilities and port metadata consumed by the framework instead of framework knowledge of `material-output`.
- Add deterministic architecture tests/checks covering the dependency direction, absence of hardcoded built-in node types in framework code, registry/self-registration behavior, generic output-node rules, and the separately emitted node chunk.
- Document the framework/node boundary, registration contract, bundle layout and loading order, dependency rules, and the step-by-step process for adding a node in `docs/architecture.md`, linked from `README.md`.
- Preserve all existing user-visible behavior: node types, IDs, catalog labels/categories, ports, parameters and defaults, schema v1 projects, validation error codes/messages, previews, sphere behavior, export filenames/metadata, and current tests.

## Capabilities

### New Capabilities

- `node-architecture`: Framework/node dependency inversion, self-registering node extensions, startup-loaded separate node bundle, capability-driven output-node behavior, and contributor architecture documentation.

### Modified Capabilities

None. Existing `material-editor` behavior is preserved without requirement changes.

## Impact

- Affected code: `plugin/src/graph/` (catalog, project, validation), `plugin/src/webgpu/` (shader generation, graph/node preview plans and renderers, map export), `plugin/src/export/`, `plugin/src/sphere/`, `plugin/src/components/` (node catalog UI and editor), plugin entry points, and `plugin/vite.config.ts`.
- New framework contracts/registry and `plugin/src/nodes/` bundle modules; new `docs/architecture.md` and a `README.md` link.
- No changes to `sdk/`, the plugin manifest or permissions, project schema v1, exported file formats/metadata, or rendering backend/fallback behavior.
- Non-goals: runtime discovery or installation of external/third-party node bundles, publishing nodes as a separate npm workspace/package, adding or changing node types or editor features, changing catalog/validation/export behavior, or adding new rendering backends.
