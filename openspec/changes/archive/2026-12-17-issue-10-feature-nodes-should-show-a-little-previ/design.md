# Design

## Context

The graph editor renders `GraphNode` cards as absolutely positioned React HTML in `plugin/src/components/NodeCard.tsx`, with an SVG wire layer in `GraphEditor.tsx`. Layout constants live in `plugin/src/components/graphLayout.ts` (`NODE_WIDTH = 230`, `PORT_TOP_OFFSET = 40`, `PORT_ROW_HEIGHT = 24`), and wire endpoints are computed from `portCenterY(outputIndex)`/`portCenterY(inputIndex)`.

Rendering already has reusable WebGPU pieces: `shaderGen.ts` generates node/source WGSL and uniforms for `PREVIEW_NODE_TYPES` plus `image`/`material` sources, `graphPlan.ts` walks upstream ports into ordered steps, and `previewRenderer.ts` renders 256×256 `rgba8unorm` targets to its canvas. The current preview plan requires a Map Output and rejects the whole graph when validation has errors, so it cannot be reused unchanged for per-node evaluation. `MapPreviewPanel.tsx` owns one renderer/canvas and must stay unchanged.

The issue clarification settled the scope: preview all nodes that have a texture map output, composite multi-output nodes into one preview, show a placeholder when evaluation fails, and place the preview inside the card between the header and port rows. See `proposal.md` for motivation and `specs/material-editor/spec.md` for required behavior.

## Goals / Non-Goals

**Goals:**

- Add an inline preview region to every catalog node with a `color`, `gray`, or `normal` output port, with a fixed 128×128 render target and one composite image for multi-output nodes.
- Evaluate only the requested node's upstream dependencies, independently of Map Output wiring and unrelated graph validation errors, returning per-node errors that map to a neutral placeholder.
- Cache and lazily schedule previews so editing and dragging stay responsive and unchanged nodes are not re-rendered.
- Keep card geometry and wire anchors aligned from a single layout constant shared by `NodeCard` and `GraphEditor`.
- Keep existing map preview, sphere preview, export, schema v1, manifest permissions, and SDK usage untouched.

**Non-Goals:**

- Per-output preview tabs/selection, zoom/pan inside previews, or interactive channel inspection.
- Previewing Map Output nodes, unknown nodes, or nodes without texture outputs.
- Persisting preview images or cache keys in `*.material.json` or adding project fields.
- Refactoring `WebGpuPreviewRenderer`, `MapPreviewPanel`, or `PbrSpherePanel` to share a device or canvas.
- Adding a WebGL or CPU rendering fallback, new manifest permissions, or new dependencies.

## Decisions

### Derive preview capability from node output ports

Add a small pure helper (for example in `plugin/src/graph/catalog.ts` or a preview helper module) that returns a definition's texture outputs: ports whose `kind` is `color`, `gray`, or `normal`. A node is previewable when that list is non-empty. This makes every generator, image/material input, filter, blend, ramp, math, and channel node previewable automatically, excludes `map-output` (no outputs) and unknown nodes, and stays in sync with the catalog instead of maintaining a second node-type list.

### Build per-node preview plans instead of reusing the Map Output plan

Add `plugin/src/webgpu/nodePreviewPlan.ts` with `NODE_PREVIEW_SIZE = 128` and a `buildNodePreviewPlan(project, nodeId, workspace-independent inputs, resolution = NODE_PREVIEW_SIZE)` result shaped as `{ ok: true, outputs: Array<{ portId, textureKey}>, steps, resolution }` or `{ ok: false, error }`.

- Traverse each texture output of the target node through the same upstream dependency rules as `buildPreviewPlan`, sharing computed `(nodeId, portId)` steps across multiple target outputs.
- Do not walk from a Map Output and do not apply `validateProject`'s whole-graph error list. Local dependency errors (missing required input, cycle in the reachable subtree, invalid/unknown node in the path, unsupported node type) return `{ ok: false }`.
- Reuse `PreviewStep`, `textureKey`, `previewRenderer`'s source resolution behavior, and `generateNodeShader`/`generateSourceShader`; source nodes (`image`, `material`) remain leaves whose workspace reads happen at render time.
- Keep `buildPreviewPlan` and `graphPlan.ts` unchanged for the map preview so existing behavior and tests are unaffected. A shared internal traversal helper can be factored only if it does not alter the existing plan API or errors.

### Composite multi-output nodes into one 128×128 image

A dedicated node preview renderer renders each root output port from the plan into its own 128×128 `rgba8unorm` texture, copies the pixels back, and composes them into one 128×128 image in output port order. Single-output nodes use the whole image. Multi-output nodes use a reading-order grid: `cols = ceil(sqrt(count))`, `rows = ceil(count / cols)` (2×2 for Channel Split's 4 outputs, 3×2 for Material Input's 6 outputs), each output scaled into its cell. The composite is what the card displays; no per-port preview DOM or selector is added.

The renderer uses its own `GPUDevice` and offscreen textures with `COPY_SRC`, requiring no canvas context and never touching `MapPreviewPanel`'s 256×256 canvas. It lazily initializes on the first scheduled preview to avoid work when no previewable node is visible, caches shader pipelines per node type/input count, and disposes all resources on unmount. Any initialization, shader, source-read, or device-loss failure is reported as `{ ok: false }` for the affected node so the card shows the placeholder; no WebGL/CPU fallback is attempted. Tests run against a small renderer/engine interface with a fake implementation.

### Cache previews by reachable graph fingerprint

Add a `nodePreviewKey(project, nodeId, resolution)` fingerprint covering the target node's id/type/params and, recursively, every reachable upstream node id/type/params, connecting ports, and source path/folder params (plus resolution). This makes a node's key change exactly when its own or an upstream dependency's preview-relevant state changes, and leaves unrelated nodes' keys unchanged.

A `NodePreviewController` (kept independent from React) stores an in-memory `Map<nodeId, { key, status, image }>` and exposes states `pending`, `ready`, and `unavailable`. On project changes it:

- Removes entries whose node no longer exists or is no longer previewable.
- Invalidates entries whose fingerprint changed (which naturally covers edited nodes and their downstream dependents).
- Keeps entries whose fingerprint is unchanged so cached images are reused without rendering.

Nothing from this map is serialized into the project. Project reloads and session replacement clear the cache. Source *content* changes made outside the project cannot be observed without reading files; cache keys track source paths and node params, and a failed preview render invalidates that node's entry so a later edit/render can re-read sources. This matches the in-memory, non-persistent caching scope in the spec.

### Lazily schedule visible nodes with debounce, drag pause, and serialized rendering

`GraphEditor` wires each previewable card's preview element into a visibility tracker and owns a `NodePreviewController`. Scheduling follows these rules:

- Only previewable nodes currently visible in the graph viewport are queued. Visibility uses `IntersectionObserver` rooted at the `.graph-canvas` scroll container when available; in environments without it (including jsdom tests) nodes are treated as visible so tests can drive scheduling deterministically.
- Project/param edits debounce scheduling (default ~150 ms, injectable for tests) so rapid edits produce one evaluation after edits settle.
- While a node drag is in progress (`dragRef`/drag state), scheduling is paused; after the drag ends and any pending debounce settles, visible affected previews are scheduled.
- The controller runs a single worker loop so at most one `renderNodePreview` call is in flight. Before starting a queued node it re-reads the project and skips work whose key changed or whose node is no longer visible/current; stale results are discarded. Failed nodes store `unavailable` without blocking other queue entries.

The visibility observer, debounce timer, and engine are injectable/composable so unit tests can assert which nodes are requested and how often without a GPU.

### Reserve preview layout above the ports and share it with wires

Put preview geometry constants in `plugin/src/components/graphLayout.ts`:

- `NODE_PREVIEW_SIZE = 128` (render target edge).
- `NODE_PREVIEW_HEIGHT = NODE_WIDTH` (display band fills card width as a square band).
- `hasNodePreview(definition)` and an extended `portCenterY(portIndex, previewHeight = 0)` that adds the preview height above the existing port rows.

`NodeCard` renders the `.node-preview` region immediately after `.node-header` and before `.node-ports` for previewable definitions, with the fixed preview height and full card width. `GraphEditor.buildWires` passes `hasNodePreview(definition) ? NODE_PREVIEW_HEIGHT : 0` for both source and target endpoints so SVG wires meet the shifted port dots. Non-previewable and unknown nodes keep zero preview height and existing geometry. The preview area is always rendered for previewable nodes across pending/ready/unavailable states so port positions and wires do not jump as renders complete.

### Keep React presentation thin and accessible

`NodeCard` accepts a preview state prop (state plus optional 128×128 image data) and renders:

- A `<canvas role="img" aria-label={`Preview for ${definition.label} ${node.id}`}>` with the image drawn/intrinsic 128×128, styled with `--exo-*` tokens and `width: 100%`.
- A neutral `.node-preview-placeholder` with visible text (`Preview pending…` or `Preview unavailable`) when there is no image; it is plain content, not `role="alert"` or a live region, so failures never interrupt the editor.

The preview region has `pointer-events`/selection behavior consistent with the card and does not add interactive controls. Existing `.graph-canvas` scrolling and card z-order remain; nodes are not restacked. Preview styling uses existing `--exo-surface`, `--exo-border`, `--exo-bg`, `--exo-muted-fg` tokens so dark/light/high-contrast themes continue to follow the shell.

## Risks / Trade-offs

- [Small 128×128 composite cells make multi-output previews low-detail] → Composite cells still show each output's current state as requested; zoom/detail inspection remains in the existing map preview and is out of scope.
- [A second WebGPU device alongside the map preview can add memory/startup cost] → Initialize lazily only when a visible previewable node is scheduled, render serially, reuse pipelines, dispose on unmount, and record device failure as placeholders.
- [GPU readback and image composition can stutter editing] → Debounce edits, pause during drags, only schedule visible nodes, one render in flight, and cache by reachable fingerprint.
- [Wire endpoints drift from port rows when preview height changes] → Export preview height from `graphLayout.ts`, use the same helper in `NodeCard` and `buildWires`, and assert aligned endpoints in layout/editor tests.
- [Stale previews if cache keys miss a dependency field] → Build the key from a full recursive upstream fingerprint with explicit tests for params, connections, source paths, and unrelated-edit reuse.
- [Tests in jsdom lack WebGPU and `IntersectionObserver`] → Put the engine, visibility, and debounce behind injectable interfaces with deterministic defaults, and verify existing editor tests keep working with placeholders.
- [Material Input previews issue repeated workspace reads when errors or edits occur] → Cache successful source textures within the node renderer session, invalidate failed cache entries, and keep source errors limited to the node placeholder rather than adding alerts.

## Migration Plan

No migration is needed. The feature is additive in the UI and preview pipeline; project files remain schema v1 and no manifest or permission changes are required. Rollback removes the node preview component/controller/renderer and layout offset, leaving nodes, wires, map preview, sphere preview, and export unchanged.
