# Proposal

## Why

The PBR sphere preview currently shades the sphere with a bespoke WebGPU fragment shader (`pbrShader.ts`) that produces visibly incorrect results: the HDRI environment is over-bright and shows aliasing/checkerboard patterns, and dragging to orbit rotates the environment lighting along with the sphere. Unconnected optional map defaults also need to be verified against standard PBR values.

Per the clarified scope on issue #33, WebGPU is retained because its shader pipeline is needed for 2D map generation (the procedural/filter graph is evaluated in WGSL). The final sphere preview presentation does not have to stay on WebGPU and may use an existing standard PBR rendering library so metallic-roughness shading, environment prefiltering, color management, and orbit behavior are correct by construction. This boundary must be documented.

## What Changes

- **BREAKING** (behavioral): Replace the custom WebGPU sphere shading pass with a standard PBR preview rendered by `three.js` (`WebGLRenderer` + standard metallic-roughness material). Remove the custom `pbrShader.ts` sphere shader and its sphere uniform/environment bindings from the preview renderer.
- Keep node shader evaluation, sphere map generation, 2D map preview, and export map rendering on WebGPU with no fallback. The sphere renderer library is only the final preview display layer, not a fallback for map generation or 2D rendering.
- Feed the PBR sphere preview from WebGPU-generated PBR maps at the project export resolution target (1k/2k/4k with existing 1k fallback), read back for display, and light it with the bundled local Poly Haven HDRI converted to a prefiltered environment map (no runtime network fetch).
- Correct PBR appearance: appropriate sRGB/linear map color spaces, prefiltered environment/IBL reflections, OpenGL tangent-space normal handling, roughness/metalness/AO response, and tone-mapped output, eliminating the over-shiny HDRI and checkerboard artifacts.
- Decouple orbit from environment lighting: dragging rotates the sphere/material orientation relative to a fixed camera and fixed HDRI environment, so the HDRI/reflections do not rotate with the sphere.
- Audit and apply standard neutral defaults consistently for unconnected optional maps across sphere preview and export: Base Color / Diffuse white, flat Normal (128, 128, 255), Roughness ≈0.5 (128), Metalness 0, AO 1 (255), Height mid-gray (128). No project schema changes.
- Show actionable errors when the sphere display renderer cannot initialize or the bundled HDRI is missing/invalid, while 2D previews and export remain usable. Update baseline requirement wording for the WebGPU-only boundary and orbit behavior.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `material-editor`: Replace the custom WebGPU sphere shading with a standard library-based PBR preview using WebGPU-generated maps and bundled HDRI, decouple orbit from environment rotation, clarify WebGPU's scope (map generation/2D preview/export), and make unconnected channel defaults consistent and explicit.

## Impact

- Dependencies: add `three` (with matching TypeScript typings if needed) to `plugin/package.json` and the lockfile; bundled by Vite with no runtime network fetch.
- Rendering code: `plugin/src/components/PbrSpherePanel.tsx`, `plugin/src/webgpu/previewRenderer.ts`, new sphere map readback/display modules (for example under `plugin/src/sphere/`), `plugin/src/webgpu/hdri.ts`, `plugin/src/webgpu/pbrPlan.ts`, and removal of `plugin/src/webgpu/pbrShader.ts` and its tests.
- Tests: update sphere-related preview renderer, panel, sidebar, HDRI, and shader tests to cover the library renderer, map readback, defaults, orbit decoupling, and error states without weakening existing 2D/export coverage.
- Documentation: document the WebGPU map-generation boundary versus the library-based sphere preview in repository docs/change design.
- Not affected: `sdk/`, plugin manifest/permissions, project schema v1, node catalog, graph validation, export naming/format/metadata, and theme tokens.
