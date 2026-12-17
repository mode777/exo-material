# Tasks

## 1. Dependency and architecture boundary

- [x] 1.1 Add `three` (and matching TypeScript typings if the chosen version does not include them) to `plugin/package.json` and update the lockfile; verify `npm install`, `npm run typecheck --workspace plugin`, and `npm run build --workspace plugin` succeed with the dependency bundled.
- [x] 1.2 Document the rendering boundary in `README.md` (and concise module-boundary comments where code is added later): WebGPU remains required for node shader evaluation, PBR map generation, 2D previews, and export with no fallback, while the final PBR sphere display uses a standard PBR library; update the manual sphere verification steps to describe fixed-environment orbit and library preview behavior. Verify the documentation explicitly states this boundary and that no runtime HDRI network fetch was introduced.

## 2. WebGPU sphere map generation and readback

- [x] 2.1 Extract sphere map generation from the custom sphere draw path in `plugin/src/webgpu/previewRenderer.ts` into a dedicated WebGPU sphere map renderer that uses `buildSpherePlan` and `resolveSpherePreviewResolution`, renders each connected sphere map at the target resolution, downsamples to a bounded preview texture size for readback, fills unconnected maps from `DEFAULT_MAP_RGBA`, and returns RGBA pixels for baseColor/normal/roughness/metalness/ao. Verify unit tests cover map pixel output, resolution targeting, 4k-to-1k fallback, and the 1024-unsupported error without moving map generation off WebGPU.
- [x] 2.2 Preserve reuse and lifecycle behavior in the sphere map renderer: reuse generated preview maps when only orientation changes, regenerate when project content or export resolution changes, dispose textures/buffers, and report actionable errors when WebGPU or map generation fails. Verify tests assert orbit-only updates do not regenerate maps and that disposal frees resources.
- [x] 2.3 Remove the custom sphere shader pass, sphere uniform buffer, environment upload, and sphere bindings from `plugin/src/webgpu/previewRenderer.ts`; delete `plugin/src/webgpu/pbrShader.ts` and `plugin/src/webgpu/pbrShader.test.ts`. Move/update the sphere resolution, fallback, and error tests from `plugin/src/webgpu/previewRenderer.test.ts` into sphere map renderer tests without dropping coverage, and verify 2D preview tests still pass with no dead sphere-shader references.

## 3. Three.js PBR sphere display renderer

- [x] 3.1 Implement a sphere preview display renderer module (for example `plugin/src/sphere/SpherePreviewRenderer.ts`) using three.js `WebGLRenderer`, fixed camera, `SphereGeometry`, and a standard metallic-roughness material, with sRGB output, tone mapping, and an injectable renderer factory for tests. Verify unit tests inspect the configured renderer/material color spaces, tone mapping, and disposal behavior.
- [x] 3.2 Build the environment from the bundled local HDRI by reusing `loadBundledHdri` and `decodeRadianceHdr`, uploading linear equirectangular pixels with correct mapping/flip, and running `PMREMGenerator` to produce `scene.environment`; ensure no network environment fetch occurs. Verify tests assert PMREM/environment setup and an actionable error for missing or invalid HDRI data.
- [x] 3.3 Create and update three.js textures from the WebGPU sphere map pixels and from `DEFAULT_MAP_RGBA` for unconnected channels, with Base Color / Diffuse marked sRGB and normal/roughness/metalness/AO/height marked linear, OpenGL normal orientation, and AO using the sphere UV channel required by the chosen three.js version. Verify tests assert each map's color space, default texture values, and that connected maps override defaults.
- [x] 3.4 Implement orbit rendering by rotating only the sphere mesh/group yaw and pitch with the existing `pbrOrbit.ts` math while the camera and environment/orientation remain fixed; orbit changes SHALL redraw without reloading maps or HDRI. Verify tests assert the sphere rotation changes, camera and environment orientation do not change, and HDRI/map loading counts remain unchanged during orbit.
- [x] 3.5 Handle display renderer initialization failures (for example unavailable WebGL context) with an actionable error and full resource cleanup. Verify a test simulates renderer/context creation failure and asserts the actionable error is reported without throwing.

## 4. Panel integration, defaults parity, and errors

- [x] 4.1 Integrate the WebGPU sphere map renderer and three.js display renderer in `plugin/src/components/PbrSpherePanel.tsx`: generate maps first, update the display on project/export-resolution edits, apply orbit rotations without map regeneration, update status text, cancel stale async work, and dispose both resources on unmount. Update `plugin/src/components/PbrSpherePanel.test.tsx` and `plugin/src/components/MaterialSidebarApp.test.tsx` mocks/tests to verify live graph updates, resolution changes, orbit behavior, and cleanup.
- [x] 4.2 Make panel errors independent: WebGPU/map-generation failure shows the sphere map error; display renderer initialization failure shows an actionable sphere display error while 2D map preview and export controls remain available; bundled HDRI failure shows an actionable error without remote fallback. Verify component tests cover renderer failure alongside 2D preview/export availability and map-generation failure without substituting the library renderer.
- [x] 4.3 Audit default map handling end to end and confirm preview/export parity using `DEFAULT_MAP_RGBA`: baseColor white, normal `[128,128,255]`, roughness `[128,128,128]` (~0.5), metalness black, AO white, height mid-gray, with correct sRGB/linear interpretation in the sphere display. Extend or add tests in `catalog.test.ts`, `mapExporter.test.ts`, and sphere renderer tests asserting the shared values and consistent decoding; confirm no project schema changes.
- [x] 4.4 Update error wording and assertions that previously claimed sphere paths “do not fall back to WebGL” in `plugin/src/webgpu/hdri.ts`, `plugin/src/webgpu/hdri.test.ts`, `plugin/src/webgpu/pbrPlan.ts`, and `plugin/src/webgpu/pbrPlan.test.ts` so sphere map generation says it does not lower resolution or move map generation off WebGPU, and HDRI errors remain actionable and network-free; verify updated tests pass without weakening 2D/export WebGPU-only error coverage.

## 5. Verification

- [x] 5.1 Run `bash scripts/factory/checks.sh` and verify `npm test`, `npm run lint`, `npm run typecheck`, and `npm run build` all pass; review the final diff to confirm `sdk/`, manifest permissions, project schema, node catalog definitions, export naming/metadata, factory files, and main specs are unchanged, and that the WebGPU-versus-library preview boundary is documented.

## Workflow follow-up

- Archive the change after the project's review requirements are satisfied.
- Verify the archived result.
