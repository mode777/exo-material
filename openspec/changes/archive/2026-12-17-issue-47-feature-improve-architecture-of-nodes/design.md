# Design

## Context

The node model is currently centralized in the framework. `plugin/src/graph/catalog.ts` owns `NODE_DEFINITIONS`, PBR map constants (`PBR_MAPS`, `PBR_MAP_LABELS`, `MAP_OUTPUT_KINDS`, `DEFAULT_MAP_RGBA`), and `createEmptyProject()` hardcoded to `material-output`. `plugin/src/graph/validate.ts`, `plugin/src/webgpu/graphPlan.ts`, `shaderGen.ts`, `previewRenderer.ts`, `mapExporter.ts`, `sphereMapRenderer.ts`, and `nodePreviewPlan.ts` compare `node.type` against built-in IDs or maintain node-type sets. Material Input metadata/ARM resolution and the material picker are also framework modules, `NodeCard.tsx` checks `node.type === 'material'`, and export/sphere/UI code depends on fixed PBR map names and suffixes.

The issue clarification settled the scope: the node bundle is a Vite-emitted internal chunk loaded at startup (not a runtime-discovered external bundle), and every existing node—including Image Input, Material Input, and Material Output—moves into that bundle so the built-ins dogfood the extension contract. See `proposal.md` for motivation and `specs/node-architecture/spec.md` for required behavior.

## Goals / Non-Goals

**Goals:**

- Make the framework registry and extension contracts the only coupling point between framework and nodes, with a statically enforceable one-way import rule.
- Move all node definitions, evaluation behavior, output capability metadata, workspace material resolution, and parameter picker behavior into `plugin/src/nodes/`.
- Replace framework type checks, node-type sets, and PBR map constants with registry lookups and capability/port metadata.
- Emit a dedicated production node chunk loaded before any page operation that needs node definitions.
- Add deterministic source-boundary tests, registry/capability tests, and a build assertion for the separate chunk, plus architecture documentation.

**Non-Goals:**

- Runtime discovery, installation, or sandboxing of third-party node bundles; dynamic plugin loading; or changing the Exo manifest.
- Moving nodes into a separate npm workspace, repository, or published package.
- Adding new node types, categories, parameters, UI, schema fields, or changing existing node/catalog/validation/export behavior.
- Changing WebGPU rendering algorithms, shader math, sphere PBR shading, or export metadata structure.
- Genericizing framework categories into a node-provided menu registry; existing categories and labels remain framework UI constants.

## Decisions

### Define the boundary by ownership and composition roots

- **Framework** is all production source under `plugin/src/` outside `plugin/src/nodes/*` and the composition roots.
- **Node bundle** is `plugin/src/nodes/**`: one self-registering module per built-in node plus `index.ts` side-effect imports in current catalog order. Material-only helpers (Poly Haven metadata parsing, ARM resolution, material folder picker validation) also live under `plugin/src/nodes/` because they are Material Input behavior.
- **Composition roots** are `plugin/src/editor.tsx` and `plugin/src/panel.tsx`; they may import both framework modules and the node bundle so startup can compose them. They contain no node-specific logic. `plugin/src/controller.ts` continues to handle manifest/shell registration only and does not need the catalog.
- Framework shared contracts and registry live under `plugin/src/framework/` (for example `nodeContract.ts` and `nodeRegistry.ts`). Existing framework modules keep their current paths to limit churn; they import contracts from this folder instead of importing node code.

Alternative considered: moving all framework files into a `plugin/src/framework/` tree. Rejected to avoid a large path-only refactor; the boundary is defined by dependency direction and enforced by tests, not by moving every existing module.

### Use a mutable framework registry with self-registering modules

- `plugin/src/framework/nodeRegistry.ts` exposes a process-wide active registry with insertion-order preservation, plus helpers to create/reset isolated registries for tests. The API covers `registerNode`, `getNodeRegistration`, `getNodeDefinition`, `listNodeDefinitions`, and reset/test registration. Lookups are resolved at operation time, not cached at import time, so test-registered nodes and late-loaded bundle modules work naturally.
- `registerNode(registration)` requires a valid definition and throws an actionable error naming the duplicate type if a type ID is already registered; it never overwrites an existing registration. Built-in node modules call it as a module side effect (for example `registerNode({ definition, shader: ... })`).
- Registration includes:
  - `definition`: existing `NodeDefinition` metadata (type, label, category, description, inputs, outputs, params) private to nodes and exposed through the registry.
  - Optional `shader` hook: returns a node module's WGSL fragment body and packed uniform buffer for a `{ params, portId, resolution }` evaluation step. The framework keeps the common vertex shader, `Params` uniform struct, input texture declarations/bindings, and generic pipeline creation; each node owns its fragment body and uniform packing.
  - Optional `source` hook: resolves a leaf node's output port to a framework `ResolvedImageSource` (`path`, optional channel) using `params`, `portId`, and a framework workspace-reader contract. The framework keeps generic image reading, MIME detection, decoding, texture upload, channel selection, and rendering. Image Input returns its path; Material Input owns metadata parsing and ARM channel resolution.
  - Optional `paramActions`: keyed actions referenced by `ParamDefinition.action` metadata. The framework renders a generic action button and invokes the registered handler with framework-provided shell picker and workspace text reader services; the handler returns `{ status: 'selected', patch }`, `{ status: 'cancelled' }`, or `{ status: 'error', error }`. Material Input registers its `folder` action and preserves the existing **Pick material…** validation/error flow.
- Definition metadata gains generic capability fields rather than framework switches:
  - `NodeDefinition.outputNode?: { singleton: true; defaultOnBlank?: { x: number; y: number }; missingCode: string; duplicateCode: string }`.
  - `PortDefinition` gains optional `defaultRgba?: readonly [number, number, number, number]`, `exportSuffix?: string`, and `pbrChannel?: 'baseColor' | 'normal' | 'roughness' | 'metalness' | 'ao' | 'height'`.
  - `ParamDefinition` gains optional `action?: { id: string; label: string }`.
- The Material Output node definition carries the existing six input ports (IDs, labels, kinds, optional/required flags), plus per-port `defaultRgba`, `exportSuffix`, and `pbrChannel` values, and `outputNode` with the existing blank placement `{ x: 320, y: 60 }` and existing validation codes `missing-material-output`/`duplicate-material-output`. A new port ordering or map metadata requires only a node definition change.

Alternative considered: passing a registry instance through every component and renderer. Rejected because components already call catalog helpers directly and self-registration is inherently global; isolated registries for tests provide the needed determinism without threading a dependency through the whole UI tree.

### Generalize output nodes and output slots in framework consumers

Add framework helpers that resolve the registered output-node definition from its capability and read its ordered input ports as output slots. Replace hardcoded `material-output`, `PbrMap`, and PBR constant usage as follows:

- **Project defaults:** `createEmptyProject()` finds the registered definition with `outputNode.defaultOnBlank`, creating one node with `node-1`, the definition defaults, and the declared position. Saved projects are still never modified on load.
- **Validation:** output-node counting and missing/duplicate issues come from `outputNode.singleton` plus `missingCode`/`duplicateCode`; messages are composed from `definition.label` so existing Material Output codes/messages remain identical. Required Base Color enforcement continues through the existing generic non-optional input check.
- **Output slots:** preview map options/order/labels, default pixels, export suffixes, export file loop, metadata keys/labels, and sphere channel selection come from the ordered output ports of the registered output node. `PbrMap` becomes a slot ID string type (for example `OutputSlotId`), and `PbrChannel` is the framework rendering role that slots may declare. `DEFAULT_MAP_RGBA`, `PBR_MAPS`, `PBR_MAP_LABELS`, `MAP_OUTPUT_KINDS`, and export suffix mappings move into the Material Output definition (with `exportPaths.ts`/`metadata.ts` reading slot metadata).
- **Blank/unknown output node handling:** if no output-node capability is registered, generic missing-output validation and preview/export errors still apply without referencing a built-in type ID. Framework error text uses the registered output label where currently it says "Material Output".

This keeps PBR channel semantics in the sphere renderer contract while removing any knowledge of which node type supplies those channels or which node type is the output node.

### Route evaluation, planning, and UI actions through registrations

- `graphPlan.ts` and `nodePreviewPlan.ts` no longer check `SOURCE_NODE_TYPES` or `PREVIEW_NODE_TYPES`. A node is evaluable when its registration has a `source` or `shader` hook (and the requested output port exists); otherwise planning returns the existing `Node "<id>" (<label>) is not supported by the preview renderer.` message.
- `shaderGen.ts` becomes generic wrapper/binding code that calls the registered `shader` hook; node modules own the previously switched fragment bodies and `packUniforms` branches. `previewRenderer.ts`, `mapExporter.ts`, `sphereMapRenderer.ts`, and `nodePreviewRenderer.ts` call the generic `generateNodeShader` path or, when the registration has a `source` hook, the generic source path instead of comparing `step.nodeType` strings.
- `NodeCard.tsx` renders a picker button for any parameter whose definition declares `action`, and `GraphEditor` routes the action through a generic callback. `MaterialEditorApp`/session provide generic `requestFiles`/`readText` services; node-owned action handlers perform metadata-specific selection/validation. The material document toolbar/UI text remains the same.
- `GraphEditor` categories and catalog menus already filter definitions; they read `listNodeDefinitions()` from the registry. Keeping category labels in the framework is intentional; the definition provides category membership.

### Emit and load a dedicated Vite chunk at startup

- `plugin/vite.config.ts` assigns every module under `plugin/src/nodes/` to a `nodes` chunk via `build.rollupOptions.output.manualChunks`, so production builds emit a separate hashed JavaScript asset containing the node bundle and node-only material helpers, shared with both editor and panel entries as needed.
- `plugin/src/editor.tsx` and `plugin/src/panel.tsx` statically import the node bundle (`import './nodes'`) before starting their framework logic. ES module evaluation guarantees registration completes before `main()` parses projects or mounts components. No external discovery or network loading is introduced.
- Add a small Vite build-time assertion plugin that inspects emitted chunks and fails `npm run build` if no separate node chunk exists, if built-in node modules are not grouped in it, or if editor/panel entries do not load it. This makes `npm run build` in `scripts/factory/checks.sh` deterministically enforce the bundle requirement without adding a nested build to Vitest.

Alternative considered: dynamic `import('./nodes')` awaited in startup. It also yields a chunk, but static side-effect import with explicit chunk grouping is simpler, avoids async startup states, and still emits/loads a separate asset; tests and build assertion pin the behavior.

### Enforce boundaries and document the architecture deterministically

- Add a source-scanning architecture test using the TypeScript parser (already a dependency) that inspects `plugin/src/**/*.ts(x)` excluding tests, `nodes/`, and the composition roots: no framework file may import a path resolving under `plugin/src/nodes/`, and no framework production file may contain built-in node type identifiers in type checks/calls/registrations. Category identifiers that collide with a node type ID (notably `math`) are permitted only in category declarations; the test allowlists those locations explicitly. The same test verifies node modules do not import framework internals forbidden by an exported contract allowlist if practical, and always verifies no reverse import.
- Registry and behavior tests run with an isolated or reloaded registry populated from the node bundle. Existing catalog/project/validation/shader/preview/export/sphere/UI tests remain and must keep asserting the existing outputs/messages; test setup imports the node bundle so current helper imports continue to work through registry-backed adapters.
- Add `docs/architecture.md` with sections for responsibilities/boundary rules, contract and capability reference, registration lifecycle, bundle chunk layout/startup order, output-node capability example, adding-a-node checklist, and verification commands. Link it from `README.md` near the repository layout/rendering boundary.

## Risks / Trade-offs

- [Broad refactor can regress preview/export/validation behavior] → Migrate incrementally (definitions first, then output capabilities/slots, then evaluation/actions), keep existing tests asserting exact codes/messages/output/metadata, and add generic capability tests.
- [Global registry causes test-order coupling] → Provide reset/isolated registry helpers and deterministic node bundle import in test setup; duplicate registration throws instead of silently shadowing.
- [Generic output slot metadata might drop a PBR-specific subtlety] → Material Output port metadata carries all current values (IDs, labels, kinds, required flags, default RGBA, suffixes, channel roles); assert exported filenames/metadata against `ref/metadata.json` and preserve sphere channel mapping tests.
- [Shader hook contract could leak framework WGSL assumptions] → Keep a small stable hook shape: node returns fragment body + uniform buffer while framework owns common declarations/bindings; migrate existing bodies verbatim and compare generated WGSL/behavior in tests.
- [Vite chunk grouping could be broken by future import changes] → Build-time assertion fails when built-ins are not in a separate node chunk or entries do not load it; architecture test enforces import direction.
- [Material picker move could alter shell error handling] → Keep generic picker transport/error mapping as a framework service contract while Material-specific metadata validation moves to the node action; preserve existing picker tests and messages.
- [Docs drift from contracts] → Keep architecture doc concise with references to contract files and a checklist tied to the architecture tests/checks.

## Migration Plan

1. Introduce framework node contract/registry modules and move built-in definitions into self-registering `plugin/src/nodes/` modules with a bundle `index.ts`, initially wiring framework catalog helpers to the registry while keeping behavior unchanged; load the bundle in editor/panel and tests.
2. Add output capability and port metadata, move output/preview/export/sphere/default-project/validation logic to generic registry metadata, and remove framework PBR map constants and `material-output` checks.
3. Move shader fragment/uniform hooks, source resolution hooks (including Material Input metadata/ARM code), and Material Input picker action into nodes; replace framework type switches/sets with registration dispatch.
4. Configure Vite `nodes` chunk grouping, add startup imports, add architecture source tests, registry/capability tests, and the Vite build assertion.
5. Add `docs/architecture.md`, link it from `README.md`, run `bash scripts/factory/checks.sh`, and verify the production build output contains the separate node chunk loaded by editor and panel.

No data migration or persistent state changes are required; existing schema v1 projects remain compatible. Rollback is a normal code revert because no stored format, manifest, or SDK changes are introduced.

## Open Questions

None. The clarification resolved the bundle meaning (internal Vite chunk loaded at startup) and dogfooding scope (all existing nodes moved).
