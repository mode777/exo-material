# Tasks

## 1. Preview capability, layout, and plan

- [ ] 1.1 Add pure catalog/preview helper(s) returning a node definition's texture output ports (`color`, `gray`, `normal`) and whether it is previewable, and verify with unit tests that Material Input/Channel Split expose all outputs while Map Output and unknown nodes are excluded.
- [ ] 1.2 Extend `plugin/src/components/graphLayout.ts` with `NODE_PREVIEW_SIZE = 128`, `NODE_PREVIEW_HEIGHT = NODE_WIDTH`, and `portCenterY(portIndex, previewHeight = 0)` (default preserving existing behavior); verify with unit tests that preview height shifts port anchors and a zero height preserves current positions.
- [ ] 1.3 Add `plugin/src/webgpu/nodePreviewPlan.ts` with `NODE_PREVIEW_SIZE` and a `buildNodePreviewPlan` that evaluates a target node's texture outputs from upstream dependencies without requiring Map Output or whole-graph validation; verify with unit tests for single/multi-output shared steps, output port order, missing required inputs, cycles, unsupported/unknown nodes, source path dependencies, and unrelated graph errors not blocking a valid node.

## 2. WebGPU node preview renderer

- [ ] 2.1 Add pure composite grid/image composition helpers (reading-order grid, 2×2 for four outputs, 3×2 for six outputs, 128×128 output) and verify with unit tests that every output cell appears in port order.
- [ ] 2.2 Add a dedicated node preview renderer engine that lazily requests its own WebGPU device, renders plan steps to 128×128 `rgba8unorm` textures with readback, reuses shader pipelines/source textures, composes output pixels, disposes resources, and returns structured success/failure without touching the map preview canvas; verify with renderer tests using a fake `GPUDevice` (or equivalent injectable seam) covering 128×128 targets, composite output, source resolution, pipeline reuse, failure mapping, and disposal.
- [ ] 2.3 Verify node previews make no WebGL/CPU fallback attempt and report unavailable results when WebGPU creation or rendering fails, via targeted renderer/controller tests.

## 3. Node preview cache and lazy scheduler

- [ ] 3.1 Add `nodePreviewKey(project, nodeId, resolution)` fingerprinting node type/params plus reachable upstream params/connections/source paths, and verify with unit tests that unrelated edits keep a key stable while node, upstream param, connection, and source path edits change it.
- [ ] 3.2 Add an in-memory `NodePreviewController` cache/state machine (`pending`/`ready`/`unavailable`) that reuses unchanged keys, invalidates edited nodes and downstream dependents, removes deleted/non-previewable nodes, and never mutates or serializes the project; verify with unit tests for reuse, downstream invalidation, deletion, and schema-v1 serialization remaining preview-free.
- [ ] 3.3 Add lazy scheduling with viewport visibility, injectable debounce, drag pause/resume, single in-flight sequential queue, stale-key discard, and visibility-unavailable fallback; verify with unit tests (fake timers/engine/visibility) that offscreen nodes are not requested, rapid edits render once after settling, dragging starts no render, concurrent due nodes run serially, and stale results are ignored.

## 4. Inline preview UI and graph integration

- [ ] 4.1 Update `plugin/src/components/NodeCard.tsx` and `plugin/src/styles.css` to render the full-width preview band (or neutral placeholder) between the header and ports for previewable nodes, with accessible labels, no `role="alert"` updates, and `--exo-*` theme tokens; verify with component tests for preview placement, placeholder text, accessible naming, exclusion of Map Output/unknown cards, and theme-token styling.
- [ ] 4.2 Update `plugin/src/components/GraphEditor.tsx` and `plugin/src/components/MaterialEditorApp.tsx` to create/dispose the preview controller/engine with the existing workspace reader, observe visible preview cards, pause during drags, and pass preview states to `NodeCard`; verify with component tests that visible nodes preview, offscreen nodes defer, drags pause and resume, placeholders replace with images after fixes, and preview rendering does not dirty/save project content or add alerts.
- [ ] 4.3 Update SVG wire geometry in `GraphEditor.tsx` to use the shared preview-aware port offset for source and target endpoints; verify with layout/editor tests that previewable node wires meet shifted port positions and non-previewable node geometry is unchanged.
- [ ] 4.4 Verify existing map preview, PBR sphere, export, and manifest/permission behavior via existing and added integration tests confirming 256×256 map/sphere previews, export outputs/metadata, and schema v1 remain unchanged while node previews are displayed.

## 5. Integration verification

- [ ] 5.1 Run `bash scripts/factory/checks.sh` and verify `npm test`, `npm run lint`, `npm run typecheck`, and `npm run build` all pass with no changes under `sdk/` or manifest permissions.

## Workflow follow-up

- Archive the change after the project's review requirements are satisfied.
- Verify the archived result.
