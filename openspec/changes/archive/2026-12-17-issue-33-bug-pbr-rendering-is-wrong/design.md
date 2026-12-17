# Design

## Context

See `proposal.md` — Why. Today the PBR sphere preview is drawn entirely by `plugin/src/webgpu/previewRenderer.ts` with a custom WGSL fragment shader from `plugin/src/webgpu/pbrShader.ts`. That shader samples the generated PBR maps and the bundled Radiance HDRI with a single linear tap, does its own Cook-Torrance and ambient approximation, applies an arbitrary `0.35` direct-light scale and `mix(1.0, 0.18, roughness)` specular scale, and rotates the surface normals it uses for environment lookup. This produces over-shiny environment response, unfiltered environment aliasing/checkerboard patterns, and environment lighting that rotates with the sphere.

The project's WebGPU requirement exists mainly to evaluate node graphs with WGSL shaders for 2D map generation (procedural/filter/color nodes, source decoding, and export rendering). The clarified direction on issue #33 explicitly allows the final sphere preview presentation to use an existing standard PBR library. The boundary to document and enforce is:

- **WebGPU remains mandatory** for node shader evaluation, sphere map generation, 2D map previews, and export map rendering, with no fallback backend.
- **The final PBR sphere display** uses a standard PBR rendering library (three.js) fed by the WebGPU-generated maps and the bundled local HDRI. This is a display-layer choice, not a fallback for map generation or 2D/export WebGPU paths.

Relevant existing pieces: `pbrPlan.ts` validates and plans sphere map generation at the project export resolution with 1k fallback; `graphPlan.ts`/`shaderGen.ts` execute node graphs; `hdri.ts` loads the bundled HDR asset and already has a tested Radiance RGBE decoder returning linear `Float32Array` pixels; `pbrOrbit.ts` computes clamped yaw/pitch from drag deltas; `DEFAULT_MAP_RGBA` in `catalog.ts` defines the neutral unconnected map values; `PbrSpherePanel.tsx` owns the canvas, status, and pointer handlers.

## Goals / Non-Goals

**Goals:**

- Render the PBR sphere preview with standard physically based metallic-roughness shading, correct color management, prefiltered environment/IBL reflections, OpenGL tangent-space normals, roughness/metalness/AO response, and tone mapping, eliminating the over-bright/checkerboard HDRI artifacts.
- Keep WebGPU as the sole generator of PBR maps at the configured project export resolution target (with the existing 1k fallback) and keep 2D preview/export behavior unchanged.
- Rotate only the sphere/material orientation on drag while the camera and HDRI environment remain fixed in world space.
- Apply standard neutral defaults consistently for unconnected optional maps in preview and export, with no schema change.
- Surface actionable errors for renderer initialization and bundled HDRI failures without compromising 2D preview/export availability, and document the WebGPU-versus-library boundary.

**Non-Goals:**

- Rewriting node shaders, the graph model, export naming/format/metadata, or the 2D preview renderer.
- Adding 2D map-generation fallbacks, remote HDRI downloads, WebGL fallbacks for WebGPU graph/export work, or a new custom shader.
- Changing the material project schema, node catalog, manifest permissions, SDK, or panel layout.
- Matching the reference screenshot pixel-for-pixel; correctness is judged by standard PBR behavior and defaults.

## Decisions

### Extract WebGPU sphere map generation from the preview display

Replace `WebGpuPreviewRenderer.renderSphere`'s draw-path with a dedicated map-generation result: a WebGPU-backed sphere map renderer that validates the project via `buildSpherePlan`, resolves the target through `resolveSpherePreviewResolution`, renders each connected map graph with the existing node pipeline at the target resolution, fills unconnected maps from `DEFAULT_MAP_RGBA`, and returns preview-ready RGBA pixels for the five sphere maps. The 2D preview renderer keeps only its 2D blit path; export keeps `WebGpuExportRenderer`. Shared graph-step execution helpers can be reused without changing 2D/export shader behavior.

To avoid downloading 4k textures for a small panel canvas, each generated map may be downsampled on WebGPU to a fixed preview texture size (for example 512×512) before readback, while node shaders still execute at the target resolution (1k/2k/4k with 1k fallback). This preserves the high-resolution generation requirement and keeps readback/memory bounded.

Alternative considered: repair the existing `pbrShader.ts` in WGSL. Rejected because achieving correct prefiltered IBL, color-space handling, tone mapping, and normal conventions in a bespoke shader duplicates an existing library's core competency and is exactly where the current bugs live.

### Use three.js for the final sphere display layer

Add `three` as a plugin dependency and create a sphere preview renderer module (for example `plugin/src/sphere/SpherePreviewRenderer.ts`) using:

- `WebGLRenderer` on the panel canvas with `outputColorSpace = SRGBColorSpace` and standard tone mapping (such as ACES Filmic) with a controlled exposure instead of the current ad-hoc Reinhard/`pow(1/2.2)` pipeline.
- A `Scene`, fixed perspective `Camera`, and an appropriately tessellated `SphereGeometry` mesh using `MeshStandardMaterial` (or `MeshPhysicalMaterial` with standard defaults) for metallic-roughness PBR. The camera and scene lighting are not rotated by orbit.
- Map textures created from the WebGPU readback pixels: Base Color / Diffuse with `SRGBColorSpace`; Normal, Roughness, Metalness, AO, and Height treated as linear data (`NoColorSpace`) with no sRGB decode. Normal maps use positive OpenGL orientation (`+Y`) and AO uses the sphere's UVs (duplicate UVs to the required channel for the chosen three.js version).
- Unconnected optional channels use textures built from the shared `DEFAULT_MAP_RGBA` constants with the same color-space rules, guaranteeing preview/export parity.
- A prefiltered environment built with `PMREMGenerator` from the bundled HDR asset. Reuse `loadBundledHdri` and `decodeRadianceHdr` to obtain linear float pixels, upload them as an equirectangular float/half-float data texture with the correct mapping/flip, and assign the PMREM result to `scene.environment`. This provides roughness-aware specular filtering and removes single-tap environment aliasing/checkerboard artifacts without adding a remote asset or a second HDR parser. Failed load/decode surfaces the existing actionable bundled-HDRI error (updated to drop the no-WebGL claim for the sphere display path).
- `dispose()` for textures, materials, geometry, PMREM render targets, and renderer resources on unmount or replacement.

Document the intentional WebGL/three.js display context in the repository rendering documentation and code comments, stating that WebGPU still owns node shader evaluation, map generation, 2D preview, and export with no fallback. Alternative considered: a CSS/software preview (rejected: not standard PBR) or three.js `WebGPURenderer` (rejected: WebGPU is not available in all browsers where the panel should display and adds another WebGPU context; the library display layer does not need to be WebGPU).

### Decouple orbit from the environment

Keep pointer handling in `PbrSpherePanel` and the clamped yaw/pitch math in `pbrOrbit.ts`, but apply the orbit rotation to the sphere mesh/group only. The camera and `scene.environment` stay fixed in world space, so the HDRI does not rotate with the sphere; reflections update naturally because the material's world-space normals rotate. Orbit-only changes request a redraw without regenerating WebGPU maps or reloading the HDRI. Releasing or cancelling the pointer stops updates and leaves the last orientation visible without touching the project or dirty state.

### Keep panel orchestration and errors independent

`PbrSpherePanel` owns two asynchronous resources: the WebGPU sphere map renderer (map generation) and the three.js sphere display renderer (presentation). Initialize and report errors for each independently:

- WebGPU unavailable/failure or map-generation failure shows the actionable WebGPU/map error in the sphere panel; 2D preview and export keep their own existing behavior.
- Display renderer initialization failure (for example no WebGL context) shows an actionable sphere preview error while 2D previews and export remain usable.
- Missing/invalid bundled HDRI shows an actionable lighting error and never fetches remote lighting.
- Use request tokens/cancellation and disposal so live project edits, resolution changes, and unmount do not race stale renders. The panel status copy refers to initializing/rendering the PBR sphere preview rather than initializing a WebGPU sphere pipeline.

Alternative considered: keep the sphere draw in `WebGpuPreviewRenderer` and only switch shaders. Rejected because the clarified scope treats the final preview as presentation separate from WebGPU map generation.

### Defaults and tests

Treat `DEFAULT_MAP_RGBA` as the single source of truth (base color white; normal `[128,128,255]`; roughness `[128,128,128]`; metalness black; AO white; height mid-gray) and assert parity between export defaults and sphere display textures. Remove `pbrShader.ts` and its shader-string tests because the bespoke shader is deleted; replace their coverage with tests for WebGPU sphere map generation/readback/resolution/fallback, three.js scene configuration (color spaces, tone mapping, PMREM environment, Default textures), orbit rotation with fixed environment, renderer initialization failure, and preserved 2D WebGPU-only/export behavior. Use injectable renderer factories so jsdom tests do not require a real WebGL or WebGPU context. Update prior error-message assertions that required sphere paths to say “no WebGL fallback” because the sphere display now intentionally uses a library rendering context.

## Risks / Trade-offs

- [Adding three.js increases the plugin bundle and introduces a WebGL display context] → Bundle only the needed three.js modules through Vite, keep the dependency confined to the sphere renderer module, and document that it is a display layer; verify `npm run build` succeeds and 2D/export paths do not import three.js at runtime.
- [WebGL context can fail even when WebGPU works, or vice versa] → Treat the two resources independently and surface actionable errors in the sphere panel without blocking 2D previews or export; test both failure directions.
- [Readback of 4k sphere maps is heavy] → Generate maps at target resolution on WebGPU but downsample to a bounded preview texture on WebGPU before readback; preserve resolution/fallback tests at the generation layer.
- [Color-space mistakes can make maps look washed out or too shiny] → Assign explicit sRGB/linear spaces for every map and default texture, use renderer sRGB output and tone mapping, and test texture configuration/parity.
- [Environment orientation or checkerboard regressions] → Build the environment with PMREM from the bundled HDRI with correct equirectangular mapping/flip, set the scene environment without rotating it with the sphere, and add tests asserting the environment/camera stay fixed while the sphere rotates.
- [Tests relying on the old WGSL label strings or WebGL-free sphere error text] → Update obsolete shader tests and error assertions to assert the corrected behavior rather than deleting coverage; keep 2D/export tests unchanged unless wording changes.
- [three.js API/type version mismatches] → Pin a compatible three.js version and typings (if separate) during implementation, and verify `npm run typecheck` and `npm run build`.

## Migration Plan

No project data, schema, or export format migration is required; saved material projects load unchanged. Implementation removes the custom sphere shader pass and adds the library-based display renderer. Rollback reverts the dependency, sphere renderer integration, and related tests while leaving 2D preview/export and project schema untouched. No manifest, SDK, or permission changes are involved.
