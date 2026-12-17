# Tasks

## 1. Material Output catalog and project model

- [x] 1.1 Replace the `map-output` catalog entry in `plugin/src/graph/catalog.ts` with the `material-output` node definition using typed `PbrMap`-keyed input ports (`baseColor` required; `normal`, `roughness`, `metalness`, `ao`, `height` optional) and no params/outputs, and add shared default RGBA map constants; update `plugin/src/graph/catalog.test.ts` to verify the new definition, typed ports, removal of `map-output`, and default constants, then run the catalog test.
- [x] 1.2 Update `createEmptyProject()` in `plugin/src/graph/catalog.ts` to include one default `material-output` node while keeping saved JSON parsing unchanged, and verify with `plugin/src/graph/project.test.ts` that blank text produces the default output node, existing saved projects are not modified, and schema v1 round-trips.
- [x] 1.3 Update `plugin/src/graph/validate.ts` to remove `map-output` handling and require exactly one `material-output` node with a connected required Base Color / Diffuse input, allowing optional map ports to remain unconnected; update `plugin/src/graph/validate.test.ts` for valid/invalid connections, missing/duplicate output nodes, missing Base Color, optional ports, and legacy `map-output` nodes reported as unsupported, then run the validation test.

## 2. Preview planning, renderer, and 2D preview panel

- [x] 2.1 Update `plugin/src/webgpu/graphPlan.ts` so map options come from connected `material-output` input ports in PBR order, plans are built by `PbrMap` key, and default-only plans represent unconnected optional maps; update `plugin/src/webgpu/graphPlan.test.ts` to cover connected map selection, default plans, mixed node sources, and validation failures, then run the graph plan test.
- [x] 2.2 Update `plugin/src/webgpu/previewRenderer.ts` to accept a `PbrMap` key and render default-only plans, and update `plugin/src/components/MapPreviewPanel.tsx` to select only connected Material Output maps in PBR order with a hint when none are connected; update `plugin/src/components/MapPreviewPanel.test.tsx` and `plugin/src/webgpu/previewRenderer.test.ts`, then run both tests.
- [x] 2.3 Update `plugin/src/components/MaterialEditorApp.test.tsx` projects from `map-output` to `material-output` and add coverage for a blank project showing the default Material Output node and a legacy saved project remaining unchanged with an unsupported-node validation error; run the component test file.

## 3. PBR sphere preview and export defaults

- [x] 3.1 Update `plugin/src/webgpu/pbrPlan.ts` and the sphere fallback textures in `plugin/src/webgpu/previewRenderer.ts` to use connected Material Output maps and shared default values for unconnected optional maps (flat normal, mid-gray roughness, black metalness, white AO); update `plugin/src/webgpu/pbrPlan.test.ts` and `plugin/src/components/PbrSpherePanel.test.tsx`, then run those tests.
- [x] 3.2 Update `plugin/src/export/exportMaterial.ts`, `plugin/src/webgpu/mapExporter.ts`, and export renderer interfaces to iterate all six `PBR_MAPS` slots by map key, rendering connected graphs and constant default pixels for unconnected optional slots while preserving file naming and metadata structure; update `plugin/src/export/exportMaterial.test.ts` and `plugin/src/webgpu/mapExporter.test.ts`, then run both tests.
- [x] 3.3 Update `plugin/src/components/ExportPanel.test.tsx` and the export mocks in `plugin/src/components/MaterialEditorApp.test.tsx` to the map-key export contract and verify a Material Output project with defaulted slots exports successfully, then run both component tests.

## 4. Cleanup and verification

- [x] 4.1 Remove or update remaining `map-output` test/code references (including `plugin/src/webgpu/shaderGen.test.ts` if it still asserts map-output behavior) and grep `plugin/src` for stale `map-output` production references, confirming only legacy-validation scenarios mention it.
- [x] 4.2 Run `bash scripts/factory/checks.sh` and verify `npm test`, `npm run lint`, `npm run typecheck`, and `npm run build` all pass with no schema, SDK, or manifest changes.

## Workflow follow-up

- Archive the change after the project's review requirements are satisfied.
- Verify the archived result.
