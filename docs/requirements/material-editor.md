# material-editor Requirements

## Purpose
A node-based Exo plugin for authoring PBR materials and exporting their texture maps and metadata.

## Requirements

### Requirement: Open material projects
When a user opens a `*.material.json` file in Exo, the material editor SHALL mount its frame editor and load and display the saved node graph.

#### Scenario: Open a saved material project
- **WHEN** a user opens a `*.material.json` file in the Exo workspace
- **THEN** the material editor mounts a frame editor and displays the saved node graph

### Requirement: Save graph edits
When the user saves a material project, including with the `Ctrl+S` / `Cmd+S` editor shortcut, the material editor SHALL send the current graph through the Exo save handler and reflect the save result in dirty state. In the ready editor, `Ctrl+S` / `Cmd+S` SHALL request a shell save through `editor.requestSave()` and suppress the browser default save dialog while leaving content transfer and dirty handling on the existing save handler and result path; the shortcut SHALL be a no-op when no editor save capability is available or the session is disposed.

#### Scenario: Save with the keyboard shortcut
- **WHEN** the ready editor has an editor client with `requestSave` and the user presses `Ctrl+S` or `Cmd+S` without Alt or Shift anywhere in the editor, including in the canvas, a button, an input, or a select
- **THEN** the editor suppresses the browser default and calls `editor.requestSave()` once, regardless of dirty state or focus target, while save content still transfers only through the existing `onSaveRequest` handler and results are handled through `onSaveResult`

#### Scenario: Shortcut is unavailable or the session is disposed
- **WHEN** the editor client is absent or lacks `requestSave`, or the session has been disposed, and the user presses `Ctrl+S` or `Cmd+S`
- **THEN** the editor does not request a save and does not suppress the browser default

#### Scenario: Non-save key combinations
- **WHEN** the user presses plain `S`, `Ctrl+C`, `Alt+S`, `Ctrl+Alt+S`, or `Ctrl+Shift+S` in the editor
- **THEN** the editor neither suppresses the default nor requests a save

#### Scenario: Save succeeds
- **WHEN** the user saves an edited material project and the Exo shell accepts the save
- **THEN** the current graph is written to the `*.material.json` file and the tab's dirty state clears

#### Scenario: Save conflict preserves the buffer
- **WHEN** a save conflicts with an external change or the Exo shell reports a save failure
- **THEN** the tab remains dirty and the unsaved buffer stays intact

### Requirement: Provide the v1 node catalog

The material editor SHALL provide procedural generator, image input, Material Input, filter/blend/color-ramp, math/channel, Compose Material and Decompose Material, and Material Output nodes, including a Material catalog category.

#### Scenario: Author with the node catalog

- **WHEN** the user builds a material graph
- **THEN** the catalog exposes procedural generators (noise, Voronoi, gradients, patterns), image inputs, Material Input, filters/blends/color ramps, math/channel operations, Compose Material and Decompose Material under a Material category, and a Material Output node with typed inputs for Base Color / Diffuse, Normal (OpenGL), Roughness, Metalness, AO, and Height / Displacement

#### Scenario: Mix is available in the Blend category

- **WHEN** the user opens the node catalog in the editor
- **THEN** the merged Mix (`mix`) node is listed in the Blend category with required `A` and `B` inputs, an optional gray `Factor` input defaulting to `0.5` when unconnected, a single `Output`, and select parameters for Data Type (`color` default, `gray`/Float, and `normal`), Blend Type defaulting to Mix across Blender Mix modes, Clamp Factor (On/Off, default On), and Clamp Result (On/Off, default Off), with no `opacity` parameter; the old `blend-normal` node is no longer listed

#### Scenario: Map Output is no longer offered

- **WHEN** the user opens the node catalog in the editor
- **THEN** the legacy Map Output (`map-output`) node type is not listed, and the Material Output node is the only output node type

### Requirement: Blend inputs with Blender-style Mix modes and Reoriented Normal Mapping

The material editor SHALL provide a merged Mix (`mix`) node whose port kinds and output kind follow its Data Type select (Color → `color`, Float/Gray → `gray`, Normal → `normal`). In Color mode it SHALL apply Blender-style Mix blend formulas; in Float/Gray mode it SHALL mix the scalar channel; in Normal mode it SHALL blend OpenGL tangent-space normal maps using Reoriented Normal Mapping (the angle-corrected algorithm used by Unreal Engine's `BlendAngleCorrectedNormals`). It SHALL use the Factor input directly without opacity multiplication, defaulting to `0.5` when unconnected, apply Clamp Factor and Clamp Result independently, and output alpha 1. Its preview, node preview, and export SHALL be evaluated through the existing node registry like every other node.

#### Scenario: Mix color inputs with Blender Mix blend modes

- **WHEN** the Mix node is in Color mode and receives 0–1 RGB inputs on `A` and `B`, a Factor input, and a blend mode
- **THEN** it mixes the inputs using Blender's Mix blend formulas (Mix, Darken, Multiply, Burn, Lighten, Screen, Overlay, Soft Light, Hard Light, Difference, Exclusion, Hue, Saturation, Color, Value, Divide, Add, Subtract, Linear Light, Dodge), applies Clamp Factor and Clamp Result independently, uses `0.5` when Factor is unconnected, and outputs alpha 1

#### Scenario: Mix float or gray inputs

- **WHEN** the Mix node is in Float/Gray mode and receives grayscale inputs on `A` and `B`
- **THEN** its `A`, `B`, and `Output` ports use the `gray` kind, it mixes the scalar channel with Factor, applies the clamp toggles, and outputs a gray-compatible RGB value with alpha 1

#### Scenario: Blend normal maps with Reoriented Normal Mapping

- **WHEN** the Mix node is in Normal mode and receives 0–1 RGB normal maps on `A` and `B` and a grayscale `Factor` input
- **THEN** its ports use the `normal` kind, it decodes the OpenGL tangent-space RGB inputs from 0–1, computes the angle-corrected Reoriented Normal Mapping blend with direct Factor, applies Clamp Factor and Clamp Result, renormalizes and re-encodes the result to 0–1 RGB with alpha 1, and connects to Material Output's Normal (OpenGL) slot while being rejected from Base Color

#### Scenario: Validate Mix port kinds by Data Type

- **WHEN** the user changes Data Type or attempts to connect an input or output of a mismatched kind
- **THEN** ports resolve to `color`, `gray`, or `normal` from the selected Data Type, matching connections and an unconnected optional Factor are accepted, mismatched input and output connections are rejected with the existing data-kind mismatch error, changing Data Type invalidates incompatible existing connections, and missing required `A` or `B` inputs are reported

#### Scenario: Preview and export Mix through the registry

- **WHEN** a graph connects a Mix node in Color or Normal mode into a matching Material Output slot and renders a preview, node preview, or export
- **THEN** the Mix node is planned and evaluated through the existing node registry and shader hook without framework or schema changes, the Factor binding is recorded in step inputs (or `null` when unconnected), and generated shaders bind `A`, `B`, and `Factor` in definition order and default an unconnected Factor to `0.5`

#### Scenario: Parse saved Mix nodes with new defaults

- **WHEN** a saved schema-v1 project contains a `mix` node missing the new Mix parameters and carrying legacy extra `opacity` data
- **THEN** parsing fills the defaults for Data Type (`color`), Blend Type (Mix), Clamp Factor (On), and Clamp Result (Off) while preserving schema v1 and legacy extra data does not break validation

### Requirement: Expose a material folder as a stack and individual map outputs
When a Material Input node references a workspace material folder containing `metadata.json` and map images, the material editor SHALL expose the full map stack, a resolved material bundle output, and individual maps/channels as connectable outputs.

#### Scenario: Resolve a material folder
- **WHEN** a Material Input node references a workspace folder containing `metadata.json` and map images
- **THEN** the material editor exposes the full map stack, a `material` output with the resolved map bundle, and individual maps/channels as image outputs that can be connected to graph nodes

#### Scenario: Decode packed ARM channels
- **WHEN** the material metadata references a packed ARM map
- **THEN** the Material Input exposes AO from the red channel, Roughness from the green channel, and Metalness from the blue channel

#### Scenario: Material bundle output matches per-map outputs
- **WHEN** a Material Input node's `material` output is used by a material consumer
- **THEN** its resolved base color, normal, roughness, metalness, AO, and height maps match the node's per-map outputs, including ARM channel resolution, and maps missing from the folder are omitted from the bundle without error on the material output while direct per-map outputs keep reporting their existing missing-map errors

### Requirement: Connect material ports only to material ports
The node graph SHALL expose a `material` port kind that connects only to other `material` ports. Connections between a `material` port and a `color`, `gray`, or `normal` port SHALL be rejected in both directions with the existing invalid-connection/type error format.

#### Scenario: Accept material-to-material connections
- **WHEN** a material output is connected to a material input
- **THEN** the connection is accepted by connection validation and the graph validates

#### Scenario: Reject material and texture kind mismatches
- **WHEN** a user attempts to connect a material output to a color, gray, or normal input, or a color, gray, or normal output to a material input
- **THEN** the connection is rejected with the existing data-kind mismatch/invalid-connection error

### Requirement: Compose and Decompose Material nodes
The material editor SHALL provide **Compose Material** (`compose-material`, category `material`) and **Decompose Material** (`decompose-material`, category `material`) nodes that bundle and unbundle material channels.

#### Scenario: Compose Material inputs and output
- **WHEN** the user configures Compose Material
- **THEN** it has a required Base Color / Diffuse color input, optional Normal, Roughness, Metalness, AO, and Height inputs, and one `material` output; a missing Base Color fails validation, and unconnected optional inputs are absent from the material bundle

#### Scenario: Decompose Material input and outputs
- **WHEN** the user configures Decompose Material
- **THEN** it has one required `material` input and six ordered outputs (Diffuse color, Normal normal, Roughness, Metalness, AO, and Height gray); a Compose Material to Decompose Material connection preserves each connected channel

#### Scenario: Missing Decompose Material channel
- **WHEN** a downstream node consumes a Decompose Material output whose material channel is missing
- **THEN** planning reports an actionable missing-map error instead of silently substituting another channel

#### Scenario: Material category and inline previews
- **WHEN** the node bundle loads and the user opens the node catalog
- **THEN** Compose Material and Decompose Material self-register under a new Material category menu, Decompose Material renders a composite inline preview of its six outputs, Material Input's inline preview still shows its six maps, and Compose Material has no inline texture preview

### Requirement: Validate graph and sources before rendering or export
If a graph or Material Input source is incomplete or invalid, then the material editor SHALL report the problem and block export.

#### Scenario: Invalid graph blocks export
- **WHEN** the graph has missing outputs, type-incompatible connections, cycles, or other structural validation errors and the user starts an export
- **THEN** the material editor reports the validation problems to the user and blocks export

#### Scenario: Unreadable material source blocks export
- **WHEN** a Material Input source has missing or unreadable metadata or map files and the user starts an export
- **THEN** the material editor reports an actionable error and blocks export

#### Scenario: Multiple connections into one input still validate
- **WHEN** a loaded project file contains multiple connections into the same input
- **THEN** validation continues to report the `multiple-input-connections` error for that invalid loaded project; the error is retained for loaded-file detection and is not removed by single-connection replacement behavior

### Requirement: Show 2D map previews

While editing a material, the material editor SHALL render the selected map connected to the Material Output node in a 2D preview in the right side panel, offering only connected map ports in PBR map order.

#### Scenario: Preview updates after graph edits

- **WHEN** the user selects a connected map on the Material Output node or edits the graph
- **THEN** the right side panel renders the selected map in a 2D preview and updates it to reflect the edit

#### Scenario: 2D preview keeps its preview resolution

- **WHEN** the project export resolution changes
- **THEN** the 2D map preview continues to render at its 256×256 preview target size

#### Scenario: Only connected map ports are selectable

- **WHEN** the Material Output node has Base Color / Diffuse connected and Roughness unconnected
- **THEN** the preview map selector offers Base Color / Diffuse and does not offer Roughness

#### Scenario: No connected material output map

- **WHEN** the graph has no Material Output node with a connected map port
- **THEN** the side panel shows a hint to connect a material output map instead of rendering a map preview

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

### Requirement: Export the PBR map set

When the user starts an export, the material editor SHALL render and write the Material Output node's six PBR map slots into the sibling export folder in PBR map order, using unchanged file naming, resolution, and format settings.

#### Scenario: Export configured maps

- **WHEN** the user starts an export for a valid material project
- **THEN** the material editor writes the Base Color / Diffuse, Normal (OpenGL), Roughness, Metalness, AO, and Height / Displacement map files into the sibling export folder in PBR order, with connected maps rendered from their graphs and unconnected optional slots rendered with default map values

### Requirement: Support output resolution and image formats
The material editor SHALL let the user choose 1k, 2k, or 4k square resolution and PNG or JPG with quality control for an export.

#### Scenario: Configure export settings
- **WHEN** the user configures export settings before exporting
- **THEN** the material editor lets the user choose square 1k, 2k, or 4k resolution (default 2k) and PNG or JPG with JPG quality control, and applies those settings to the exported maps

### Requirement: Export compatible metadata.json
When an export completes, the material editor SHALL write a `metadata.json` compatible with the reference structure in `ref/metadata.json`.

#### Scenario: Write metadata alongside exported maps
- **WHEN** an export completes
- **THEN** the material editor writes `metadata.json` into the sibling export folder with `schemaVersion`, `generator`, `source`, `selection`, and `files` map entries compatible with the structure in `ref/metadata.json`

### Requirement: Write exports via workspace files without disturbing the project tab
When export writes files to the workspace, the material editor SHALL use `workspace:files` and leave the material project tab state unchanged.

#### Scenario: Export derived files
- **WHEN** the user exports a material project
- **THEN** exported map files and `metadata.json` are written through `workspace:files` into the sibling export folder without opening document tabs or marking the material project dirty

#### Scenario: Surface workspace write errors
- **WHEN** writing an exported file fails because of a workspace permission, capability, quota, or conflict error
- **THEN** the material editor surfaces the error to the user

### Requirement: Follow the Exo shell theme
While mounted in the shell, the material editor SHALL apply and follow the shell theme using SDK tokens.

#### Scenario: Follow shell theme changes
- **WHEN** the Exo shell switches between dark, light, and high-contrast themes
- **THEN** the editor background, text, inputs, focus, and selection follow the shell using `--exo-*` tokens, `followTheme()` updates, and high-contrast theme mapping

### Requirement: Pick a Material Input folder from workspace metadata

The material editor SHALL provide a **Pick material…** action on a Material Input node that opens the Exo workspace file picker for a single `metadata.json` selection and, on success, stores the selected file's containing workspace folder in the node's existing `folder` parameter.

#### Scenario: Choose a workspace metadata file

- **WHEN** the user activates **Pick material…** on a Material Input node and selects `/PolyHaven/rock_face_03/metadata.json` in the workspace picker
- **THEN** the node's `folder` parameter is updated to `/PolyHaven/rock_face_03`, the project is marked dirty as a normal graph edit, and the saved project remains schema v1 with no new node or parameter schema

#### Scenario: Cancel the picker

- **WHEN** the user dismisses the workspace picker without selecting a file
- **THEN** the node's current `folder` value and the project content remain unchanged, and no new edit or dirty transition is recorded

#### Scenario: Keep the picker request single-file

- **WHEN** the user activates **Pick material…**
- **THEN** the picker is requested without multi-select, and a picker request already in flight is not duplicated

### Requirement: Validate a selected material before updating the node

When a file is selected from the workspace picker, the material editor SHALL require the file to be named `metadata.json` and SHALL read and validate its material metadata before replacing the node's `folder` parameter; any rejected selection SHALL leave the current folder unchanged and show an actionable error.

#### Scenario: Reject a non-metadata file

- **WHEN** the user selects a workspace file whose basename is not `metadata.json` (for example `/PolyHaven/rock_face_03/rock_face_03_diff_2k.jpg` or `/PolyHaven/rock_face_03/other.json`)
- **THEN** the material editor shows an actionable error naming the required `metadata.json` file, and the node's existing `folder` value and project content remain unchanged

#### Scenario: Reject unreadable metadata

- **WHEN** the user selects a `metadata.json` path that cannot be read from the workspace
- **THEN** the material editor shows an actionable error, and the node's existing `folder` value and project content remain unchanged

#### Scenario: Reject invalid material metadata

- **WHEN** the user selects a `metadata.json` file whose content is not valid JSON or has no usable `selection.maps` entries
- **THEN** the material editor shows the validation error, and the node's existing `folder` value and project content remain unchanged

### Requirement: Preserve manual folder entry and report picker failures

The Material Input node SHALL keep its **Material folder** text field available for manual entry alongside **Pick material…**, and any picker failure SHALL be reported to the user without preventing manual entry or changing the current folder.

#### Scenario: Enter a folder manually

- **WHEN** the user edits the **Material folder** text field directly
- **THEN** the typed folder value is stored in the node's `folder` parameter as before, independently of the picker

#### Scenario: Picker unavailable or denied

- **WHEN** the Exo shell does not support the workspace file picker, the plugin lacks picker permission, or the picker request fails with a shell error
- **THEN** the material editor shows an actionable error that manual folder entry remains available, and the node's current `folder` value and project content remain unchanged

### Requirement: Render the ready editor view without an in-page header

The ready material editor view SHALL render without an in-page application header, title, file path, or Saved/Unsaved changes status pill, leaving file identity and dirty state indication to the Exo shell tab.

#### Scenario: Render the ready editor without a header

- **WHEN** a material project session is ready and the editor displays the node graph
- **THEN** the ready editor view has no `<header>` application header, does not show the "Exo Material" heading, does not display the project file path, and does not show a "Saved" or "Unsaved changes" status pill

#### Scenario: Keep dirty tracking and shell reporting

- **WHEN** the user edits the graph and later saves successfully
- **THEN** the session still marks the project dirty and clean and reports that state through the existing Exo shell save and dirty mechanism, without displaying a status pill in the editor view

#### Scenario: Keep the project path available to export

- **WHEN** the user exports a valid open material project
- **THEN** the editor still supplies the project path used to derive the sibling export folder, even though the path is no longer displayed in a header

#### Scenario: Keep the boot and error view heading

- **WHEN** the editor mounts without a session or with a boot error
- **THEN** the boot/error view still shows the "Exo Material" heading and an alert with the error message, and no editable editor view is rendered

### Requirement: Use a native Exo right-side panel frame
The material editor SHALL be split into a main project frame and a native Exo right-side panel frame shown and hidden through Exo's native panel controls. The panel SHALL be declared as an Exo panel, registered by the plugin controller, and follow the shell theme using SDK theme tokens.

#### Scenario: Register and mount the right-side panel
- **WHEN** the Exo shell registers the plugin and opens a material project
- **THEN** the manifest declaration and controller registration expose a native right-side panel frame, the project graph renders in the editor frame, and the sidebar tools render in the separate panel frame

#### Scenario: Show and hide with Exo panel controls
- **WHEN** the user hides and shows the material panel through Exo's native panel controls
- **THEN** the native panel frame hides and reappears without the editor frame rendering a duplicate inline sidebar

#### Scenario: Panel follows the shell theme
- **WHEN** the Exo shell switches between dark, light, and high-contrast themes
- **THEN** the native panel frame follows the shell theme using `--exo-*` tokens and live theme updates

### Requirement: Compose the native panel without connections or WebGPU diagnostics
The native right-side panel SHALL show the 2D map preview, PBR sphere preview, graph validation, export settings, and export controls. It SHALL NOT render connection-management UI or WebGPU probe/adapter information, while preview and export failures still show actionable WebGPU errors.

#### Scenario: Panel shows the sidebar tools
- **WHEN** the native panel renders for an active material project
- **THEN** it shows the 2D map preview, PBR sphere preview, validation, export settings, and export controls

#### Scenario: Connections and WebGPU probe are absent
- **WHEN** the native panel renders for a project with connections and a WebGPU-capable browser
- **THEN** no connection list or connection removal control is shown in the panel and no WebGPU probe canvas, adapter name, vendor, architecture, or device information is shown

#### Scenario: Actionable rendering errors remain visible
- **WHEN** WebGPU is unavailable or a preview/export operation fails
- **THEN** the affected preview or export section shows an actionable error and does not fall back to WebGL

### Requirement: Synchronize the native panel with the active material editor
The native panel SHALL target the active material editor and reflect its live project state including unsaved edits. Panel export settings changes SHALL update the editor project as normal edits, and panel export SHALL write files without dirtying or changing the project.

#### Scenario: Handle no active material editor
- **WHEN** the panel opens while no material editor is active
- **THEN** the panel shows a no-active-material-editor state and renders no material previews or export controls for another surface

#### Scenario: Reflect unsaved live graph edits
- **WHEN** the user edits the graph in the material editor without saving
- **THEN** the panel updates its previews, validation issues, and export source data to match the unsaved editor buffer

#### Scenario: Follow active editor switches
- **WHEN** the active surface switches between two material editor tabs or to another plugin surface
- **THEN** the panel switches to the newly active material editor's project state or shows the no-active-material-editor state

#### Scenario: Update export settings from the panel
- **WHEN** the user changes resolution, format, or JPG quality in the panel's export settings
- **THEN** the active editor project's export settings update through the normal edit path, the tab becomes dirty, and a later save persists the change

#### Scenario: Export from the panel without dirtying
- **WHEN** the user starts an export from the panel for a valid active project
- **THEN** the export uses the live project state and current export settings, writes maps and `metadata.json` through workspace files, and leaves the project content and dirty state unchanged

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

### Requirement: Auto-reveal the Material panel for the active material editor

The material editor SHALL ask the Exo shell to show the declared
`material-sidebar` panel through the SDK panel-request capability when a
material project opens and when its editor tab becomes active again. It SHALL
keep Exo's native panel controls authoritative, SHALL NOT auto-hide the panel
when focus leaves material editors, and SHALL degrade safely when panel
requests are unavailable.

#### Scenario: Open a material project

- **WHEN** the user opens a `*.material.json` material project in an Exo shell
  that supports panel requests
- **THEN** the material editor asks the shell to show the `material-sidebar`
  panel and the native Material panel becomes visible for that material editor

#### Scenario: Return to an open material editor tab

- **WHEN** an already-open material editor tab becomes the active tab again
  after the user switched to another tab or surface
- **THEN** the material editor asks the shell to show the `material-sidebar`
  panel again for that material editor

#### Scenario: Ignore other surfaces and editor instances

- **WHEN** an active-editor notification targets another plugin surface or a
  different material editor instance
- **THEN** the material editor does not ask the shell to show the panel on
  behalf of that notification

#### Scenario: Keep a manual hide until the next open or focus

- **WHEN** the user hides the Material panel through Exo's native panel controls
  while remaining in the same material editor
- **THEN** the editor does not immediately show the panel again, and the user
  can still show it through the native panel controls

#### Scenario: Re-show after a manual hide on later activation

- **WHEN** the user manually hides the Material panel and later opens another
  material project or switches away and back to a material editor tab
- **THEN** the material editor asks the shell to show the `material-sidebar`
  panel again for the newly active material editor

#### Scenario: Shell lacks panel request support

- **WHEN** the Exo shell reports that panel requests are unavailable
- **THEN** the editor skips automatic reveal without an error or blocking the
  graph editor, and the Material panel remains usable through native panel
  controls

#### Scenario: Panel show request fails

- **WHEN** the shell advertises panel request support but the show request is
  rejected or fails
- **THEN** the editor remains usable and displays an actionable, non-blocking
  message that the Material panel could not be opened automatically and can be
  opened from Exo's panel controls

#### Scenario: Do not auto-hide on focus loss

- **WHEN** focus leaves a material editor for another surface or tab
- **THEN** the material editor does not ask the shell to hide the
  `material-sidebar` panel, leaving hiding to Exo's native panel controls

### Requirement: Introduce a Material Output node

The material editor SHALL provide a Material Output node type (`material-output`) with typed input ports for Base Color / Diffuse (`color`, required), Normal (OpenGL) (`normal`), Roughness (`gray`), Metalness (`gray`), AO (`gray`), Height / Displacement (`gray`), and a `material` input that is an alternative to the six individual map inputs. It SHALL have no output ports and no map selector parameter.

#### Scenario: Connect different map types

- **WHEN** the user connects a color source to Base Color / Diffuse, a normal source to Normal (OpenGL), and grayscale sources to Roughness, Metalness, AO, and Height / Displacement
- **THEN** each connection is accepted and the graph validates with no errors

#### Scenario: Reject incompatible map types

- **WHEN** the user attempts to connect a grayscale output to Base Color / Diffuse or a color output to Normal (OpenGL)
- **THEN** the connection is rejected with an actionable type error

#### Scenario: Mixed sources on one output node

- **WHEN** the user connects outputs from procedural nodes, Material Input nodes, and image inputs to different ports on the same Material Output node
- **THEN** all type-compatible ports can be connected independently on that single node

### Requirement: Accept a material bundle on Material Output

Material Output SHALL accept either the six individual map inputs or one connected `material` input. A connected `material` input SHALL satisfy the required Base Color / Diffuse requirement; mixing the `material` input with any individual map connection SHALL report an actionable validation error and block preview and export; direct map connections SHALL behave unchanged. For each output slot, a connected `material` input SHALL resolve the corresponding bundle channel, missing optional channels SHALL use the existing neutral defaults, and a missing Base Color SHALL report an actionable error.

#### Scenario: Material input satisfies Base Color

- **WHEN** Material Output has only its `material` input connected to a material source
- **THEN** validation accepts the graph and does not report missing Base Color; an unconnected Material Output still reports the missing required Base Color input

#### Scenario: Mixing material and individual map connections fails validation

- **WHEN** Material Output has both its `material` input and any individual map input connected
- **THEN** validation reports an actionable mixing error and blocks preview and export

#### Scenario: Material-supplied slots resolve and default like direct connections

- **WHEN** Material Output uses its `material` input and the bundle provides some or all channels
- **THEN** preview map options and sphere planning include material-supplied slots, each output slot resolves its bundle channel, missing optional channels use the existing neutral defaults without error, missing Base Color reports an actionable error, and preview, sphere, and export treat material-supplied slots like directly connected slots

#### Scenario: Equivalent map sets preserve existing behavior

- **WHEN** a material-connected graph supplies the same set of maps as an equivalent directly connected graph
- **THEN** preview, sphere, export filenames, `metadata.json`, and schema v1 project data remain unchanged

### Requirement: Validate Material Output structure

A graph SHALL contain exactly one Material Output node and its Base Color / Diffuse input SHALL be connected; optional map inputs MAY remain unconnected. Validation SHALL report missing and duplicate Material Output nodes and missing required Base Color / Diffuse input.

#### Scenario: Missing Material Output node

- **WHEN** a graph contains nodes but no Material Output node
- **THEN** validation reports a missing Material Output error with no output node id

#### Scenario: Duplicate Material Output nodes

- **WHEN** a graph contains two Material Output nodes
- **THEN** validation reports a duplicate Material Output error identifying the extra node and blocks preview and export

#### Scenario: Base Color / Diffuse is required

- **WHEN** the Material Output node has no connected map inputs, or has only optional maps connected
- **THEN** validation reports that the required Base Color / Diffuse input is not connected

#### Scenario: Optional maps remain unconnected

- **WHEN** the Material Output node has Base Color / Diffuse connected and some or all optional map inputs unconnected
- **THEN** validation reports no errors for the Material Output node

### Requirement: Handle legacy Map Output nodes without migration

Existing saved projects that contain legacy `map-output` nodes SHALL NOT be migrated or rewritten on load. Validation SHALL report each legacy `map-output` node as an unsupported/unknown node type and block preview and export.

#### Scenario: Open a legacy project

- **WHEN** the user opens a schema v1 project containing a `map-output` node
- **THEN** the project content is preserved, validation reports the node type as unsupported, and preview and export are blocked with an actionable error

#### Scenario: Replace a legacy node manually

- **WHEN** the user deletes the legacy `map-output` node, adds a Material Output node, and connects its map inputs
- **THEN** the graph validates normally with no schema change

### Requirement: Add Material Output to new projects by default

When a new or blank material project is created, the material editor SHALL include one Material Output node by default. Loading an existing saved project SHALL NOT insert or modify Material Output nodes.

#### Scenario: Blank project includes a Material Output node

- **WHEN** the editor loads empty or whitespace-only project content
- **THEN** the initial project graph contains one Material Output node

#### Scenario: Existing saved project is left unchanged

- **WHEN** the user opens a saved project that has no Material Output node
- **THEN** the editor does not insert a Material Output node, the loaded content and dirty state are unchanged, and validation reports the missing Material Output error

#### Scenario: Default output is saved with edits

- **WHEN** the user edits a project that started blank and saves it
- **THEN** the saved schema v1 project includes the default Material Output node alongside the user's edits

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

### Requirement: Bounded node canvas viewport

The material editor SHALL render the node graph inside a bounded canvas viewport that fills the available width and height of the editor frame after fixed editor chrome, and pans and zooms graph content independently of the editor header, graph toolbar, and side panel.

#### Scenario: Canvas fills the available graph area

- **WHEN** the material editor displays a project graph in the ready editor view
- **THEN** the node canvas occupies all remaining space in the editor frame below the graph toolbar, expanding in both width and height instead of collapsing to a small strip, while the header, graph toolbar, and side panel remain fixed outside the panned and zoomed content

#### Scenario: Canvas adapts to frame and window resizes

- **WHEN** the editor frame or window is resized while a project graph is displayed
- **THEN** the node canvas expands or shrinks with the available editor frame area in both width and height without being pinned to a fixed pixel height or capped by its parent's content height

#### Scenario: Canvas size stays bounded to the editor frame

- **WHEN** nodes are added, moved far apart, or positioned outside the visible area
- **THEN** the node canvas keeps the editor frame's available size and does not grow with the number or positions of nodes

#### Scenario: Pan and zoom do not scroll the editor chrome

- **WHEN** the user pans or zooms the node canvas
- **THEN** only the node cards and wires move or scale inside the canvas while the header, graph toolbar, and side panel stay in place

#### Scenario: Usable narrow layout

- **WHEN** the editor is rendered at a narrow width below the responsive breakpoint
- **THEN** the node canvas fills the available editor height rather than using a fixed short height, remains bounded to the editor frame instead of growing with graph content, and remains usable with its own pan and zoom

### Requirement: Pan the node canvas

The material editor SHALL let users pan the node canvas by dragging with the Pan tool, dragging with the middle mouse button, dragging with the right mouse button regardless of the active tool, or holding Space and dragging with the primary mouse button, and SHALL move node cards and wires together. The native browser context menu SHALL be suppressed on the graph canvas.

#### Scenario: Pan with the Pan tool

- **WHEN** the Pan tool is active and the user presses the primary mouse button on the canvas and drags
- **THEN** the node cards and wires move together by the drag distance, and the project content and dirty state remain unchanged

#### Scenario: Pan with the middle mouse button

- **WHEN** the user presses the middle mouse button on the canvas and drags while any tool is active
- **THEN** the node canvas pans without requiring the Pan tool and without changing node coordinates in the project

#### Scenario: Pan with the right mouse button

- **WHEN** the user drags with the right mouse button on the graph canvas while any tool is active
- **THEN** the node cards and wires move together and the project content, node coordinates, serialization output, and dirty state remain unchanged

#### Scenario: Suppress the native context menu on the canvas

- **WHEN** the user right-clicks the graph canvas
- **THEN** the browser context menu is prevented on the canvas, no custom menu opens, and a right-click without dragging does not modify the project or dirty state

#### Scenario: Pan with Space held

- **WHEN** the canvas has focus and the user holds Space while pressing the primary mouse button and dragging
- **THEN** the node canvas pans instead of dragging a node or selecting canvas content

#### Scenario: Space does not intercept form editing

- **WHEN** keyboard focus is inside a text input, number input, select, or color input in the editor, or a button is being activated with Space
- **THEN** Space is not treated as a pan modifier and the form control or button receives the key normally

### Requirement: Zoom the node canvas

The material editor SHALL let users zoom the node canvas with the mouse wheel or explicit zoom toolbar controls within a bounded zoom range of 25% to 400%, scaling node cards and wires together.

#### Scenario: Mouse wheel zooms toward the pointer

- **WHEN** the user scrolls the mouse wheel over the node canvas
- **THEN** the canvas zoom changes within the 25% to 400% limits and the graph point beneath the pointer stays under the pointer

#### Scenario: Zoom toolbar controls

- **WHEN** the user activates the toolbar Zoom in or Zoom out control, or uses the active Zoom tool on the canvas
- **THEN** the canvas zoom steps in or out within the 25% to 400% limits while node cards and wires scale together

#### Scenario: Zoom limits are enforced

- **WHEN** the user continues zooming beyond 25% or 400%
- **THEN** the zoom stops at the corresponding limit without inverting or breaking the canvas transform

#### Scenario: Reset the view

- **WHEN** the user activates the toolbar Reset view control
- **THEN** the canvas zoom returns to 100% and the pan offset returns to the default origin without changing the project

### Requirement: Explicit canvas toolbar controls

The graph toolbar SHALL provide explicit, keyboard-accessible controls for the Pan tool, the Zoom tool, Zoom in, Zoom out, and Reset view, with visible active and disabled states.

#### Scenario: Active tool is exposed

- **WHEN** the user activates the Pan tool or Zoom tool
- **THEN** the active tool is indicated visually and exposed to assistive technology as a pressed toggle, and the other mode tool is not pressed

#### Scenario: Controls have accessible names

- **WHEN** the user navigates the graph toolbar with a keyboard or screen reader
- **THEN** each canvas control is a focusable button with a descriptive accessible name and its enabled or disabled state is announced

#### Scenario: Zoom controls respect limits

- **WHEN** the canvas zoom is at 400% or at 25%
- **THEN** the corresponding Zoom in or Zoom out control is disabled

### Requirement: Preserve editing and ephemeral viewport state

The pan and zoom transform SHALL be ephemeral UI state that does not alter the project schema, saved expanded coordinates, or dirty state, and graph editing SHALL remain accurate at every pan and zoom.

#### Scenario: Viewport changes do not modify the project

- **WHEN** the user pans, zooms, or resets the canvas view
- **THEN** the project content, saved node coordinates, serialization output, and dirty state remain unchanged

#### Scenario: Node dragging uses graph coordinates at any zoom

- **WHEN** the user drags a node header while the canvas is panned or zoomed and the Pan tool is not active
- **THEN** the node's stored coordinates change by the pointer delta converted to graph coordinates, the node follows the pointer, and the project is marked dirty as a normal edit

#### Scenario: Left-click editing remains available

- **WHEN** the Pan tool is not active and the user selects a node, activates a port, edits a node parameter, or activates Pick material at any pan or zoom level
- **THEN** those existing graph interactions continue to work and are positioned accurately on the transformed canvas

#### Scenario: Middle-button, right-button, and Space gestures do not trigger node edits

- **WHEN** the user starts a pan with the middle mouse button, a right-button drag, or Space plus primary drag over a node card/header, a wire, or a port
- **THEN** the canvas pans without selecting the node or wire, moving node coordinates, or starting a connection/pending wire

### Requirement: Connect ports by dragging

The material editor SHALL let users create a connection by dragging from a port to an opposite-direction port in both directions: output to input and input to output.

#### Scenario: Drag from an output to an input

- **WHEN** the user presses a mouse button on an output port, drags to a compatible input port on another node, and releases
- **THEN** a connection is added with the dragged output as its source and the target input as its destination, the project is marked dirty through the normal graph edit path, and the pending wire disappears

#### Scenario: Drag from an input to an output

- **WHEN** the user presses a mouse button on an input port, drags to a compatible output port on another node, and releases
- **THEN** a connection is added with the target output as its source and the dragged input as its destination, the project is marked dirty through the normal graph edit path, and the pending wire disappears

#### Scenario: Drag replaces an existing connection on the target input

- **WHEN** the user drags from an output to a compatible input that already has a connection, or from an input that already has a connection to a compatible output, and the new connection is otherwise valid
- **THEN** the existing connection(s) into the target input are removed, only that input's connection(s) are replaced, the input ends up with the new connection, and the project is marked dirty through the normal graph edit path

#### Scenario: Releasing on empty canvas cancels the drag

- **WHEN** the user drags from a port and releases the mouse button without being over an opposite-direction port
- **THEN** no connection is added, the pending wire disappears, and the project content and dirty state remain unchanged

### Requirement: Show a pending wire during a port drag

While the user drags from a port, the material editor SHALL display a pending wire anchored at the dragged port whose free end follows the pointer and snaps to a hovered opposite-direction port.

#### Scenario: Pending wire follows the pointer

- **WHEN** the user moves the pointer after starting a drag from a port
- **THEN** the pending wire is rendered from the dragged port to the current pointer position in graph canvas coordinates, including when the canvas is scrolled

#### Scenario: Pending wire snaps to a hovered port

- **WHEN** the pointer moves over an opposite-direction port during a drag
- **THEN** the pending wire endpoint snaps to that port's connection point

#### Scenario: Escape cancels the pending wire

- **WHEN** a port drag is active and the user presses Escape
- **THEN** the pending wire disappears and the drag ends without adding a connection or changing the project

### Requirement: Indicate incompatible drop targets

While a port drag is active, the material editor SHALL evaluate the hovered opposite-direction port with the existing connection validation and SHALL show a forbidden state with a visible blocked icon and a not-allowed cursor when the port cannot accept the connection.

#### Scenario: Occupied input remains a valid drop target

- **WHEN** the user drags a valid new connection from an output to an input that already has a connection, or from an occupied input to an output that forms a valid replacement
- **THEN** the occupied input or port is shown as a valid drop target rather than forbidden, and the existing connection is replaced on drop; exact duplicates, kind mismatches, cycles, and same-direction ports remain forbidden

#### Scenario: Incompatible port kind shows forbidden state

- **WHEN** the user drags from a port over a port whose data kind is incompatible, including a Map Output node whose configured map expects a different kind
- **THEN** the hovered target and pending wire show the forbidden indicator and not-allowed cursor, and releasing does not create a connection or change the project

#### Scenario: Duplicate or cyclic connection shows forbidden state

- **WHEN** the user drags from a port over a target that would duplicate an existing connection or create a cycle
- **THEN** the hovered target shows the forbidden indicator, and releasing does not create a connection or change the project

#### Scenario: Same-direction port shows forbidden state

- **WHEN** the user drags from an output port over another output port, or from an input port over another input port
- **THEN** the hovered port shows the forbidden indicator, and releasing does not create a connection or change the project

#### Scenario: Rejected drop reports the validation error

- **WHEN** the user releases a port drag on a forbidden opposite-direction port
- **THEN** the material editor shows the existing connection validation message in the graph alert area and leaves the project content unchanged

### Requirement: Select and highlight connections

The material editor SHALL let users select an existing wire by clicking it, SHALL visibly highlight the selected wire without making it look like a selected node, and SHALL clear wire selection when the canvas background is clicked or the selected connection no longer exists.

#### Scenario: Click a wire to select it

- **WHEN** the user clicks an existing wire in the graph canvas
- **THEN** that wire becomes selected and is visually highlighted as a wire, distinct from node selection styling

#### Scenario: Click another wire to change selection

- **WHEN** a wire is selected and the user clicks a different wire
- **THEN** the newly clicked wire becomes the only selected wire and receives the highlight

#### Scenario: Click the canvas background to clear selection

- **WHEN** a wire is selected and the user clicks the empty graph canvas background
- **THEN** the wire selection is cleared and no wire is highlighted

#### Scenario: Clear selection when the connection disappears

- **WHEN** the selected connection is removed through the sidebar Remove button, by deleting one of its nodes, or by an external project reload
- **THEN** the stale wire selection is cleared

### Requirement: Delete the selected connection

When a connection is selected, the material editor SHALL delete it with Delete or Backspace and expose a toolbar remove control; destructive key presses SHALL be ignored while focus is in an editable control.

#### Scenario: Delete the selected wire with Delete or Backspace

- **WHEN** a wire is selected and the user presses Delete or Backspace while focus is not in an editable input, select, textarea, or content-editable element
- **THEN** the selected connection is removed from the project through the normal graph edit path, the project is marked dirty, and the wire selection is cleared

#### Scenario: Remove the selected wire from the toolbar

- **WHEN** a wire is selected and the user activates the toolbar remove control for the selected connection
- **THEN** the selected connection is removed from the project, the project is marked dirty, and the wire selection is cleared

#### Scenario: Do not delete while editing a node parameter

- **WHEN** a wire is selected and focus is inside a node parameter input, select, textarea, or content-editable element, and the user presses Backspace or Delete
- **THEN** the connection remains in the project and the project content is unchanged

#### Scenario: Key presses with no selected wire do nothing

- **WHEN** no wire is selected and the user presses Delete or Backspace outside an editable control
- **THEN** no connection or other project content changes

### Requirement: Preserve click-to-connect and sidebar removal

The material editor SHALL keep the existing click-to-connect port workflow and the existing Connections sidebar remove buttons available unchanged alongside drag-to-connect and canvas wire deletion.

#### Scenario: Click-to-connect still creates a connection

- **WHEN** the user clicks an output port and then a compatible input port, as before
- **THEN** the connection is created using the existing click-to-connect workflow and validation messages

#### Scenario: Click-to-connect replaces an existing connection

- **WHEN** the user clicks an output port and then a compatible input port that already has a connection, and the new connection is otherwise valid
- **THEN** the target input's existing connection is replaced by the new connection and the project is marked dirty through the normal graph edit path

#### Scenario: Invalid click-to-connect leaves the graph unchanged

- **WHEN** the user clicks an output port and then an input port that would create an invalid connection such as an exact duplicate or kind mismatch
- **THEN** the existing validation error is reported and the existing connection(s), project content, and dirty state remain unchanged

#### Scenario: Sidebar remove still deletes a connection

- **WHEN** the user activates the Remove button for a connection in the Connections sidebar
- **THEN** that connection is removed from the project as before, without any manifest, schema, or sidebar behavior change

### Requirement: Add nodes from category menus

The graph editor toolbar SHALL present one add menu button per node category with readable category labels and SHALL open a selection of that category's node labels when activated; selecting a node SHALL add it with default parameters and automatic placement as a normal graph edit.

#### Scenario: Show one button per category instead of a single dropdown

- **WHEN** the graph editor renders its toolbar
- **THEN** the previous node-type select and separate **Add node** button are absent, and category buttons for Generator, Input, Filter, Blend, Ramp, Math, Channel, Material, and Output are available

#### Scenario: Open a category to see only its nodes

- **WHEN** the user activates the **Input** category button
- **THEN** the open menu lists Image Input and Material Input and does not list nodes from other categories

#### Scenario: Select a node to add it

- **WHEN** the user opens the **Generator** category and selects **Noise**
- **THEN** a Noise node is added with its default parameters and automatic placement, the project is marked dirty as a normal graph edit, and the saved project remains schema v1

### Requirement: Keep category menus single-open and dismissible

At most one category menu SHALL be open at a time, and the graph editor SHALL close the open menu when a node is selected, its category button is activated again, Escape is pressed, or the user clicks outside the menu; pressing Escape SHALL return focus to the triggering category button.

#### Scenario: Opening another category replaces the open menu

- **WHEN** the Generator menu is open and the user activates the Input category button
- **THEN** the Generator menu closes and only the Input menu is open

#### Scenario: Selecting a node closes its menu

- **WHEN** the user selects a node from an open category menu
- **THEN** the node is added and the menu closes

#### Scenario: Toggle the open category closed

- **WHEN** a category menu is open and the user activates the same category button again
- **THEN** the menu closes without adding a node

#### Scenario: Dismiss with Escape and restore focus

- **WHEN** a category menu is open and the user presses Escape
- **THEN** the menu closes and focus returns to the category button that opened it

#### Scenario: Dismiss by clicking outside

- **WHEN** a category menu is open and the user clicks outside that menu and its category button
- **THEN** the menu closes

### Requirement: Keep category add controls accessible and themed

Category buttons and node menu items SHALL be keyboard-operable buttons with accessible names matching their visible labels, each category button SHALL expose whether its menu is expanded, and the new controls SHALL use the existing `--exo-*` theme styling.

#### Scenario: Operate the category menu from the keyboard

- **WHEN** the user focuses the Generator category button, activates it with Enter or Space, moves focus to the Noise menu item, and activates it with Enter or Space
- **THEN** the Generator menu opens, Noise is added, and the menu closes

#### Scenario: Expose expanded state and accessible names

- **WHEN** the Input category menu is closed and then opened
- **THEN** the button's accessible name is **Input**, its expanded state changes from collapsed to expanded, and the menu items expose their visible node labels such as **Material Input**

#### Scenario: Style controls with shell theme tokens

- **WHEN** the Exo shell switches between dark, light, and high-contrast themes
- **THEN** the category buttons and open menu follow the shell theme using existing `--exo-*` tokens

### Requirement: Preserve toolbar connection controls

Replacing the add-node control SHALL leave the graph editor's pending connection hint and **Cancel connection** action available alongside the category menu buttons.

#### Scenario: Connection controls remain available

- **WHEN** the user selects an output port to start a connection
- **THEN** the pending connection hint and **Cancel connection** button appear in the toolbar alongside the category buttons, and activating **Cancel connection** clears the pending connection without changing the graph

### Requirement: Show inline node previews for texture-output nodes

Every catalog node whose definition has at least one output port of kind `color`, `gray`, or `normal` SHALL render an inline preview inside its node card between the header and the port rows, spanning the card width, without requiring the node to be connected to a Map Output.

#### Scenario: Show a preview without a Map Output connection

- **WHEN** the graph contains a texture-output node such as Noise, Mix, or Math whose required inputs are satisfied and no Map Output node is connected to it
- **THEN** that node's card shows an inline preview between its header and port rows, filling the card width, without requiring a Map Output node

#### Scenario: Omit previews on nodes without texture outputs

- **WHEN** the graph contains a Map Output node or an unknown node type
- **THEN** its card renders no inline preview area and keeps its existing card geometry

### Requirement: Collapse node cards per node

Every known node card SHALL provide a per-node collapse toggle in its header whose state is independent for each node and initially expanded. Collapsing a card SHALL hide its inline preview area (when present) and its ports section while keeping the header, delete action, and parameter controls visible and interactive. Toggle state SHALL be ephemeral UI state: it SHALL NOT be written to `*.material.json`, mark the project dirty, or persist. Wires and pending wires SHALL use collapsed-aware anchor positions at the card edge and restore per-port anchors when expanded. Preview evaluation SHALL be skipped for collapsed nodes and resume or reuse cached previews when expanded and visible. The toggle SHALL be an accessible header button with `aria-expanded`, and activating it SHALL NOT start node dragging or change selection.

#### Scenario: Toggle a single node card

- **WHEN** the user activates a node card's header collapse toggle
- **THEN** only that node collapses, the toggle exposes its state with an accessible name and `aria-expanded`, and the action does not start a node drag, change selection, modify the project, or mark it dirty

#### Scenario: Collapsed card contents

- **WHEN** a node card is collapsed
- **THEN** its inline preview element and all input and output port buttons are omitted while its header, delete button, and parameter controls remain visible and interactive; nodes without previews still hide their ports

#### Scenario: Wire anchors follow collapse state

- **WHEN** a connection or pending wire touches a collapsed node
- **THEN** the wire anchors at the collapsed card's header-side card edge and repositions when the node is expanded back to its normal port-row anchor

#### Scenario: Node previews skip collapsed cards

- **WHEN** a node is collapsed
- **THEN** preview scheduling and rendering exclude it; expanding a visible collapsed node with a pending preview schedules its render again, while a cached preview remains reusable without an unnecessary re-render

#### Scenario: Collapse state stays out of project data

- **WHEN** the user toggles node collapse state and the project is serialized or saved
- **THEN** no collapse fields appear in the schema v1 project content and the project change/dirty path is not invoked

### Requirement: Composite multi-output node previews

A node with more than one texture output port SHALL render a single composite inline preview that displays every output port; it SHALL NOT render separate per-port previews or require the user to pick an output.

#### Scenario: Composite Material Input outputs

- **WHEN** a Material Input node with Diffuse, Normal, Roughness, Metalness, AO, and Height outputs has a readable workspace material
- **THEN** its single inline preview shows all six outputs arranged in a composite, in the node's output port order

#### Scenario: Composite Channel Split outputs

- **WHEN** a Channel Split node with R, G, B, and A outputs has its required input connected
- **THEN** its single inline preview shows all four channel outputs in a composite, in the node's output port order

### Requirement: Show a placeholder when a node preview cannot be evaluated

When a node's preview cannot be evaluated, its reserved preview area SHALL show a neutral unavailable placeholder without raising a blocking editor alert or changing map preview, sphere preview, or export state.

#### Scenario: Placeholder for an unconnected required input

- **WHEN** a texture-output node has an unconnected non-optional input or is part of an invalid graph dependency such as a cycle
- **THEN** its preview area shows the neutral unavailable placeholder and no blocking alert is added to the editor

#### Scenario: Placeholder for an unreadable or invalid source

- **WHEN** an Image Input path or Material Input folder is empty, unreadable, or has invalid metadata
- **THEN** the node's preview area shows the neutral unavailable placeholder while existing validation and export rules keep reporting source errors through their own flows

#### Scenario: Replace placeholder after the node becomes evaluable

- **WHEN** the user fixes the node's inputs, params, or source so the node can be evaluated
- **THEN** the placeholder is replaced by the rendered node preview

### Requirement: Cache node previews in memory and invalidate on relevant edits

The material editor SHALL cache node preview results in memory keyed by node identity, type, params, reachable upstream graph state, and source inputs, SHALL reuse unaffected cached previews, and SHALL invalidate a node's preview and its downstream dependents when its type, params, connections, or source inputs change; previews SHALL NOT be written into the project file or any schema.

#### Scenario: Reuse a cached preview after an unrelated edit

- **WHEN** a node's preview has been rendered and the user edits a different node that is not upstream of it
- **THEN** the unchanged node keeps its cached preview without requesting a new render

#### Scenario: Invalidate edited nodes and downstream dependents

- **WHEN** the user changes a node's params, its type, an upstream connection, or its referenced workspace source
- **THEN** that node's cached preview and the cached previews of nodes downstream of it are invalidated, while unrelated cached previews remain reusable

#### Scenario: Keep previews out of the project data

- **WHEN** the project is serialized or saved with node previews displayed
- **THEN** the `*.material.json` content remains schema v1 with no preview data, cache metadata, or new node or parameter fields

### Requirement: Evaluate node previews lazily for visible nodes

The material editor SHALL schedule node preview evaluation only for previewable nodes visible in the graph viewport, SHALL debounce scheduling after graph edits settle, SHALL skip preview rendering while a node drag is in progress, and SHALL resume scheduling after the drag ends.

#### Scenario: Skip nodes outside the viewport

- **WHEN** a previewable node is outside the visible graph viewport
- **THEN** the editor does not request its preview render until the node enters the viewport

#### Scenario: Debounce rapid edits

- **WHEN** the user makes several rapid edits that affect a node's preview
- **THEN** preview evaluation is scheduled only after the edits settle instead of once per intermediate edit

#### Scenario: Skip rendering during drag and resume after drop

- **WHEN** the user drags a node
- **THEN** no node preview render is started during the drag, and affected visible previews are scheduled once the drag ends and edits settle

### Requirement: Render node previews at reduced resolution sequentially on WebGPU

Node previews SHALL be rendered at a fixed reduced resolution of 128×128 pixels on WebGPU, sequentially so that at most one node preview render runs at a time, without reusing or resizing the 256×256 map preview target and without falling back to WebGL or another rendering backend.

#### Scenario: Render a preview at reduced resolution

- **WHEN** a visible node preview is evaluated
- **THEN** its render target is 128×128 pixels, smaller than the 256×256 map preview resolution

#### Scenario: Serialize concurrent preview work

- **WHEN** several visible node previews become due at the same time
- **THEN** at most one node preview render is in progress at a time and the remaining nodes are rendered in sequence

#### Scenario: No non-WebGPU fallback for node previews

- **WHEN** WebGPU is unavailable or node preview rendering fails
- **THEN** node previews show the neutral unavailable placeholder without falling back to WebGL or another rendering backend

### Requirement: Keep node preview layout and wire anchors aligned

A previewable node's card SHALL reserve the preview area between the header and the port rows, shifting its port rows and wire anchor points downward by the preview height, while nodes without previews keep their existing port and wire geometry.

#### Scenario: Align wires with shifted ports on previewable nodes

- **WHEN** a previewable node with an incoming or outgoing connection renders its preview area
- **THEN** its port rows appear below the preview and the SVG wire endpoints meet the corresponding port dots at their shifted positions

#### Scenario: Preserve geometry on non-previewable nodes

- **WHEN** a Map Output or unknown node is rendered without a preview area
- **THEN** its port rows and wire endpoints remain at the existing non-preview layout positions

### Requirement: Present node previews with accessible, theme-consistent UI

Node previews SHALL use Exo theme tokens for their surface and borders, expose an accessible label identifying the previewed node, and expose placeholder text when a preview is unavailable, without announcing preview updates through editor alerts.

#### Scenario: Accessible preview and placeholder labels

- **WHEN** a previewable node is rendered in the graph
- **THEN** its preview has an accessible name identifying that node, and an unavailable preview exposes placeholder text without a `role="alert"` error

#### Scenario: Follow the Exo shell theme

- **WHEN** the Exo shell switches between dark, light, and high-contrast themes
- **THEN** node preview surfaces and borders follow the shell using `--exo-*` tokens

### Requirement: Preserve existing preview, export, and manifest behavior

Inline node previews SHALL NOT change map preview selection or resolution, PBR sphere rendering, export output or metadata, project schema v1, or the plugin manifest and permissions.

#### Scenario: Existing previews and export remain unchanged

- **WHEN** the graph displays inline node previews and the user previews a map, previews the PBR sphere, or exports the configured maps
- **THEN** the map preview and PBR sphere keep their 256×256 WebGPU behavior and exports keep the existing filenames, resolutions, formats, `metadata.json` structure, and workspace write flow

### Requirement: Provide consistent numeric input controls

Numeric node parameters and the export JPG quality control SHALL use a shared slider-plus-editable-field numeric input control. The control SHALL pair a range slider and an editable numeric field side by side with consistent theme styling and no native browser number stepper icons, SHALL honor explicit `min`, `max`, and `step` metadata, and SHALL derive a deterministic sensible fallback slider range when a bound is missing without restricting finite values typed into the editable field. The editable field SHALL support natural draft editing without prepending or reintroducing zeros, SHALL NOT emit empty or `NaN` values, SHALL propagate valid finite numbers on change, and SHALL revert empty or invalid drafts to the last valid value on blur. Both controls SHALL be accessible with the field retaining the parameter or field name, the slider exposing a distinct accessible name and current value, and the slider remaining keyboard adjustable. This control SHALL NOT change project schema, validation rules, or dirty-state behavior.

#### Scenario: Adjust a numeric parameter with slider and field

- **WHEN** a node has a numeric parameter such as Scale
- **THEN** the node card renders a range slider and an editable numeric field side by side, dragging or keyboard-adjusting the slider and editing the field both update the parameter through the existing `onParamChange` path, and no browser number-input stepper icons are shown

#### Scenario: Derive fallback slider ranges for unbounded parameters

- **WHEN** a numeric parameter omits `min` or `max`
- **THEN** the slider uses a deterministic sensible fallback range derived from the available definition metadata and default step, while explicit bounds and steps are honored and the editable field still accepts and commits finite values outside the slider range; existing bounded parameter validation remains unchanged

#### Scenario: Edit numeric drafts naturally

- **WHEN** the user clears the numeric field or enters intermediate draft text
- **THEN** the field does not prepend or reintroduce a zero and does not emit empty or `NaN` values, valid finite values propagate on change, and an empty or invalid draft reverts to the last valid value on blur

#### Scenario: Configure JPG quality with the shared control

- **WHEN** the export settings panel renders the JPG quality control
- **THEN** it uses the shared slider-plus-field UI with a 0–1 range and 0.05 step, updates `jpgQuality` through the existing `onChange` path, keeps the field accessible name `JPG quality` with a distinct slider accessible name, and disables both controls when the export format is not JPG

#### Scenario: Keep numeric controls accessible and themed

- **WHEN** the user navigates numeric controls with a keyboard or assistive technology or switches Exo shell themes
- **THEN** the editable field retains the parameter or field accessible name, the slider has a distinct accessible name, exposes its current value, and is keyboard adjustable, and the shared control uses `--exo-*` theme tokens
