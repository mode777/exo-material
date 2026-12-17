# Spec Delta

## MODIFIED Requirements

### Requirement: Show a lit PBR sphere preview
While editing a material, the material editor SHALL render a lit PBR sphere preview in the native Exo right side panel frame using WebGPU-generated PBR maps, a standard metallic-roughness PBR renderer, a fixed bundled HDRI environment, and orbit controls, updating it to reflect live project edits.

#### Scenario: Sphere preview updates after graph edits
- **WHEN** the user edits the graph or the material's configured PBR maps change
- **THEN** the native right side panel renders a real-time lit PBR sphere using the regenerated PBR maps and updates it

#### Scenario: Sphere preview renders with bundled HDRI lighting
- **WHEN** the PBR sphere preview renders for a valid material
- **THEN** the sphere is lit using the bundled low-resolution Poly Haven HDRI environment converted to a prefiltered environment map, without fetching lighting assets from the network at runtime

#### Scenario: Sphere preview uses standard PBR shading
- **WHEN** the PBR sphere preview renders a valid material with base color, normal, roughness, metalness, and AO maps or their defaults
- **THEN** Base Color / Diffuse is interpreted as sRGB color, normal/roughness/metalness/AO maps are interpreted as linear data, reflections come from the prefiltered environment, OpenGL tangent-space normals are applied with the correct handedness, and the final image is tone-mapped, without the environment showing checkerboard artifacts or over-bright gloss

#### Scenario: Sphere preview reports unavailable lighting asset
- **WHEN** the bundled HDRI asset is missing or cannot be decoded
- **THEN** the PBR sphere panel shows an actionable error and does not fetch a remote environment map at runtime

### Requirement: Require WebGPU and report unsupported environments
If WebGPU is unavailable or device initialization fails, then the material editor SHALL display an actionable error state for node shader evaluation, 2D previews, sphere map generation, and export without falling back to another backend. The final PBR sphere display MAY use a standard PBR rendering library and SHALL report an actionable error if that display renderer cannot initialize, while 2D previews and export remain available.

#### Scenario: Report an unsupported environment
- **WHEN** `navigator.gpu` is unavailable, no adapter is returned, or WebGPU device initialization fails
- **THEN** the material editor shows an actionable unsupported or error state for node evaluation, map generation, 2D previews, and export and does not fall back to WebGL for those operations

#### Scenario: Render with WebGPU
- **WHEN** WebGPU is available and device initialization succeeds
- **THEN** node shader evaluation, 2D preview rendering, PBR map generation for the sphere preview, and export map rendering run on WebGPU

#### Scenario: Report a sphere display renderer failure
- **WHEN** WebGPU map generation succeeds but the PBR sphere display renderer cannot initialize its rendering context
- **THEN** the PBR sphere panel shows an actionable error while 2D previews and export remain available and unaffected

#### Scenario: Do not use the sphere library as a map-generation fallback
- **WHEN** WebGPU is unavailable or map generation fails
- **THEN** the material editor does not substitute the sphere display library for 2D preview map generation, sphere map generation, or export map rendering

### Requirement: Render the PBR sphere preview at high resolution
The PBR sphere preview SHALL generate sphere maps at the project export resolution target (1k = 1024, 2k = 2048, 4k = 4096) on WebGPU when supported. If the requested target cannot be used, it SHALL fall back to 1024 when supported, and otherwise show an actionable error without lowering the map resolution or moving map generation off WebGPU.

#### Scenario: Follow the project export resolution
- **WHEN** the active project's export resolution is 2k and the WebGPU device supports 2048×2048 textures
- **THEN** the PBR sphere preview generates its maps at 2048×2048 before displaying them

#### Scenario: Fall back to 1k instead of failing
- **WHEN** the active project's export resolution is 4k but the WebGPU device cannot support 4096×4096 textures while 1024×1024 is supported
- **THEN** the PBR sphere preview generates its maps at 1024×1024 and remains usable

#### Scenario: Re-render when export resolution changes
- **WHEN** the project export resolution changes between 1k, 2k, and 4k
- **THEN** the PBR sphere preview regenerates its maps at the new target subject to the device limits and updates the displayed sphere

#### Scenario: Report when 1k is unsupported
- **WHEN** the WebGPU device cannot support 1024×1024 sphere preview targets
- **THEN** the PBR sphere panel shows an actionable error and does not generate maps at a lower resolution or on another rendering backend

### Requirement: Orbit the PBR sphere preview by dragging
The PBR sphere preview SHALL let users orbit the sphere by dragging with pointer input. Orbiting SHALL rotate the sphere and its material orientation relative to a fixed camera and fixed HDRI environment so the environment does not rotate with the sphere, and SHALL NOT modify the material project or its dirty state.

#### Scenario: Drag orbits the sphere
- **WHEN** the user presses the primary pointer on the sphere preview canvas and drags horizontally or vertically
- **THEN** the sphere rotates in response to the drag direction and re-renders with the current PBR maps and fixed HDRI lighting, while the camera and environment orientation remain unchanged

#### Scenario: Environment does not rotate with the sphere
- **WHEN** the user drags to change the sphere's yaw or pitch orientation
- **THEN** the environment map and lighting orientation stay fixed in world space while the sphere's material orientation rotates, so the HDRI image is not rotated by orbiting

#### Scenario: Release ends the orbit
- **WHEN** the user releases the pointer or the pointer is cancelled
- **THEN** orbiting stops, the last orientation remains visible, and the project content and dirty state are unchanged

### Requirement: Use sensible defaults for unconnected optional maps
For preview and export, an unconnected optional Material Output map input SHALL use a constant default map with standard neutral values: Base Color / Diffuse white, flat tangent-space Normal (128, 128, 255), Roughness approximately 0.5 (128), Metalness 0, AO 1 (255), and Height mid-gray (128). Connected maps SHALL override their defaults, and the sphere preview and export SHALL apply these defaults consistently.

#### Scenario: Sphere preview uses defaults for missing optional maps
- **WHEN** the Material Output node has Base Color / Diffuse connected and optional maps unconnected
- **THEN** the PBR sphere preview uses the connected Base Color / Diffuse and the default white Base Color, flat Normal (128, 128, 255), mid-gray Roughness (128), black Metalness (0), and white AO (255) without reporting missing optional map errors

#### Scenario: Defaults are decoded consistently in the sphere preview
- **WHEN** the sphere preview creates library material maps for unconnected channels
- **THEN** Base Color / Diffuse uses the shared white default in sRGB and normal/roughness/metalness/AO use the shared default pixel values as linear data, yielding neutral flat shading, roughness about 0.5, non-metallic response, and full ambient occlusion

#### Scenario: Export uses defaults for missing optional maps
- **WHEN** the user exports a valid material whose Material Output node has Base Color / Diffuse connected and optional maps unconnected
- **THEN** the export writes Base Color / Diffuse plus Normal, Roughness, Metalness, AO, and Height files rendered from their defaults, with unchanged suffixes and six entries in `metadata.json`

#### Scenario: Connected map replaces its default
- **WHEN** the user connects a graph to an optional map input such as Roughness
- **THEN** the sphere preview and export use the connected Roughness result instead of the default value
