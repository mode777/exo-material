# Tasks

## 1. Framework node extension contract and registry

- [x] 1.1 Create the framework node contract and registry under `plugin/src/framework/` with registration, lookup, definition listing, insertion-order preservation, duplicate-type rejection, and isolated/reset registry helpers for tests; verify with new unit tests covering registration, lookup, order, duplicate rejection, and reset.
- [x] 1.2 Extend the node contract types with generic output-node capability metadata, output port metadata (`defaultRgba`, `exportSuffix`, `pbrChannel`), parameter action metadata, and shader/source/action hook interfaces; verify `npm run typecheck` and add contract tests proving capability metadata is accepted without framework node types.
- [x] 1.3 Add a shared test helper or Vitest setup that loads the node bundle into the active registry for existing framework tests; verify existing graph/component/rendering tests still run against registry-populated definitions.

## 2. Self-registering built-in node bundle

- [x] 2.1 Create one self-registering module per built-in node under `plugin/src/nodes/` (Noise, Voronoi, Gradient, Checker, Image Input, Material Input, Blur, Mix, Color Ramp, Math, Channel Split, Channel Merge, Material Output) and a side-effect `plugin/src/nodes/index.ts` importing them in existing catalog order; verify a registry test loading the bundle matches every existing type ID, label, category, description, port, parameter, and default.
- [x] 2.2 Wire framework catalog consumers (`graph/project.ts`, `graph/validate.ts`, graph editor menus and node cards) to the registry lookups and remove the built-in definition array from `plugin/src/graph/catalog.ts`; verify existing catalog/project/validation/editor/UI tests pass and the new self-registration test passes.
- [x] 2.3 Verify duplicate-type registration behavior through the bundle registry test and keep the pre-existing `getNodeDefinition`/catalog helper behavior compatible for framework and test imports; verify `npm test` and `npm run typecheck` pass at this checkpoint.

## 3. Capability-driven output nodes and slots

- [x] 3.1 Add output-node capability handling to framework project defaults and validation so singleton cardinality, blank-project default placement, and missing/duplicate codes/messages come from the registered output definition; declare the capability on Material Output in the node bundle; verify existing blank-project and validation code/message tests pass plus a new test with an alternate registered output-capable node.
- [x] 3.2 Add generic output-slot discovery from the registered output definition's ordered ports and use it for preview map options/labels/order, unconnected default pixels, sphere channel selection, export suffixes/filenames, and metadata keys/labels; verify existing map preview, sphere, export, and `ref/metadata.json` compatibility tests pass plus a generic alternate-output-node slot test.
- [x] 3.3 Remove framework `material-output` checks and PBR map constants/unions from catalog, validation, planning, rendering, export, metadata, and UI paths, moving the current slot values into the Material Output node definition; verify `npm test` (including existing filename/metadata/preview/sphere assertions) and `npm run typecheck` pass.

## 4. Node-owned evaluation and parameter actions

- [x] 4.1 Move each procedural node's WGSL fragment body and uniform packing into its node module as a registered shader hook, and make framework shader generation/planning dispatch through the registry instead of `PREVIEW_NODE_TYPES`/`nodeType` switches; verify existing shader/preview/node-preview/export/sphere tests pass and a test with a custom registered shader hook plans and renders through the same path.
- [x] 4.2 Move Image Input path resolution and Material Input Poly Haven metadata/ARM source resolution into node modules as registered source hooks, leaving a generic framework source pipeline and workspace reader contract; verify existing Material Input/picker/preview/export tests pass, existing source error messages remain unchanged, and a registered node without an evaluation hook reports the existing unsupported-node error.
- [x] 4.3 Add generic parameter action metadata, generic action button rendering in `NodeCard`, action dispatch in `GraphEditor`, and generic workspace picker/text-reader services for node action handlers; verify component tests cover rendering and invoking a custom parameter action without node-type checks.
- [x] 4.4 Move Material Input's picker handler and metadata-specific validation out of framework modules into the node bundle, remove the framework `node.type === 'material'` check, and preserve the existing **Pick material…** UI messages and dirty-state flow; verify existing material picker and editor integration tests pass unchanged.

## 5. Separate Vite node bundle and startup loading

- [x] 5.1 Configure `plugin/vite.config.ts` to emit modules under `plugin/src/nodes/` as a separate `nodes` chunk and statically import the node bundle at the top of `plugin/src/editor.tsx` and `plugin/src/panel.tsx` before framework startup; verify `npm run build --workspace plugin` succeeds and the emitted `plugin/dist` assets contain a distinct node chunk referenced by both entry chunks.
- [x] 5.2 Add a Vite build-time assertion plugin that fails the build if the node chunk is missing, does not contain the built-in node modules, or is not loaded by editor/panel entries; verify the assertion passes on a normal `npm run build --workspace plugin` and unit-test its chunk-validation logic with a missing-chunk/negative fixture.

## 6. Architecture boundary enforcement, documentation, and integration

- [x] 6.1 Add a deterministic architecture boundary test (with a testable scanner and negative fixtures) using the TypeScript parser to verify framework production files do not import `plugin/src/nodes/` and do not hardcode built-in node type identifiers outside allowed category declarations, while node modules import only permitted framework contracts/utilities; verify the scanner tests pass and the full source scan passes.
- [x] 6.2 Add `docs/architecture.md` covering the framework/node boundary, dependency rules, node registration and extension contract, output-node capabilities/port metadata, Vite node bundle layout and startup loading, adding-a-node checklist, and verification commands, and link it from `README.md`; verify the link resolves and every required topic is present.
- [x] 6.3 Run `bash scripts/factory/checks.sh` and verify tests, lint, typecheck, and build all pass, the production build emits the separate node chunk loaded by editor and panel, no existing test was weakened or removed, and `sdk/`, manifest, schema v1, and export behavior remain unchanged.

## Workflow follow-up

- Archive the change after the project's review requirements are satisfied.
- Verify the archived result.
