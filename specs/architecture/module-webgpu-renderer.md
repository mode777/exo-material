# Module: WebGPU renderer
Purpose: Probe WebGPU, plan procedural material graphs, generate WGSL and render the selected map preview | Code: `plugin/src/webgpu/`, `plugin/src/components/MapPreviewPanel.tsx`

## Responsibilities
- `probeWebGpu(canvas, options)`: adapter/device/context/canvas-clear diagnostics panel (`WebGpuProbe`) with actionable no-fallback errors and disposal.
- `buildPreviewPlan(project, outputNodeId, resolution)`: validates the graph, resolves the selected `map-output` input, topologically orders only reachable required node output ports, records input texture bindings and optional `null` fallbacks; image/material inputs return an explicit "not available until stage 04" error.
- `generateNodeShader(step)`: generates WGSL vertex/fragment shaders and packed 16-float uniform data for `noise`, `voronoi`, `gradient`, `checker`, `blur`, `mix`, `color-ramp`, `math`, `channel-split` and `channel-merge`; rgba8unorm outputs, gray replicated to RGB; binding layout uniform 0, sampler 1 (when inputs exist), textures 2+ in catalog input order.
- `WebGpuPreviewRenderer`: creates device/context/blit pipeline, renders each plan step to a 256×256 offscreen texture through one fragment pass, blits the selected output to the canvas, serializes renders, reports validation/shader/device failures and disposes textures/buffers/device.
- Workspace sources: `plugin/src/webgpu/workspaceSources.ts` parses Poly Haven-style `metadata.json` `selection.maps`, normalizes map keys, resolves direct maps and ARM channels (R=AO, G=Roughness, B=Metalness), joins workspace paths and validates image MIME types. `PreviewWorkspaceReader` supplies UTF-8/binary reads from `MaterialEditorSession` over SDK `readFile`.
- Image/material source steps are decoded with `createImageBitmap`, uploaded via `copyExternalImageToTexture`, cached per render by path, and rendered into 256×256 outputs through copy/channel-extract WGSL (`generateSourceShader`); source errors surface in the preview panel.
- PBR sphere preview: `pbrPlan.ts` merges plans for configured `baseColor`/`normal`/`roughness`/`metalness`/`ao` outputs, deduplicating shared node steps and mapping output texture keys; `pbrShader.ts` renders a ray-sphere sphere with spherical map UVs, tangent-space normal perturbation, directional Cook-Torrance metallic/roughness lighting, ambient/AO and tone mapping. Missing maps bind solid fallbacks (white base/AO, flat normal, gray roughness, black metalness). `WebGpuPreviewRenderer.renderSphere(project, workspace?)` reuses step execution and the shared device; `PbrSpherePanel` provides the right-side sphere canvas.
- Full-resolution export rendering: `WebGpuExportRenderer` (`mapExporter.ts`) creates a headless device, evaluates preview plans at 1k/2k/4k, copies the output texture to a 256-byte-aligned readback buffer and returns packed RGBA pixels via `packAlignedRows`; it shares shader/source resolution logic with the preview path and disposes textures/buffers/device.
- `MapPreviewPanel` / `PbrSpherePanel`: right-side map selector/canvas and sphere canvas; each initializes a renderer once, passes the workspace reader, re-renders after graph/project changes, cancels stale render results and disposes on unmount.

## Interface
- `buildPreviewPlan(project, outputNodeId, resolution = 256) → { ok: true; plan } | { ok: false; error }`; `getPreviewMapOutputs(project) → { nodeId, map, label }[]`.
- `generateNodeShader(step) → { code, inputs: { portId, textureKey | null }[], uniforms: Float32Array }`; `packUniforms(step) → Float32Array(16)`.
- `WebGpuPreviewRenderer.create(canvas, { gpu? }) → Promise<WebGpuPreviewRenderer>`; `renderProject(project, outputNodeId, workspace?) → Promise<{ ok: true } | { ok: false; error }>`; `renderSphere(project, workspace?) → Promise<{ ok: true } | { ok: false; error }>`; `dispose()`.
- Errors: missing WebGPU/adapter/device/context/pipeline or render failures return/throw actionable messages; no WebGL fallback.

## Relevant details (optional)
- Preview resolution is fixed at `PREVIEW_SIZE = 256` for v1, independent of export resolution.
- Blur is a single-pass 3×3 box blur scaled by radius; optional inputs bind the 1×1 white fallback texture.
- Tests: `plugin/src/webgpu/graphPlan.test.ts`, `shaderGen.test.ts`, `pbrPlan.test.ts`, `pbrShader.test.ts`, `previewRenderer.test.ts`, `probe.test.ts`, `workspaceSources.test.ts`, `plugin/src/components/MapPreviewPanel.test.tsx`, `PbrSpherePanel.test.tsx`.
- WGSL/runtime execution in a real GPU browser was not interactively verified in this headless environment; shader/plan/metadata resolution and build/deploy smoke are automated.
- Full-resolution export rendering remains a future stage.

## Dependencies (optional)
- Uses: Node graph, Browser WebGPU, `@webgpu/types`
- Used by: Editor UI, Exporter (later)

## Decisions (optional)
| Date | Decision | Why | Alternatives | Status |
|---|---|---|---|---|
| 2026-12-15 | WebGPU + WGSL for preview and map generation | User selected WebGPU only | WebGL2-first, WebGL2 fallback | active |
| 2026-12-15 | Injectable probe module + visible status panel | De-risks device/context availability and keeps failure paths testable without browser GPU | Inline navigator.gpu check only | active |
| 2026-12-15 | One fragment pass per required node output with offscreen textures + final blit | Simple graph evaluation extensible for image/material inputs in stage 04 | Single mega-shader, CPU evaluation | active |
| 2026-12-15 | Fixed 256×256 preview target and single-pass blur | Responsive v1 preview with simple shader set | Export-sized preview, multi-pass blur | active |
| 2026-12-15 | PBR sphere uses fixed directional Cook-Torrance lighting and solid map fallbacks | Self-contained preview without IBL assets; stable with partial map sets | Image-based lighting, require all maps | active |
