# Spec Delta

## MODIFIED Requirements

### Requirement: Show 2D map previews
While editing a material, the material editor SHALL render the selected map output in a 2D preview inside the native Exo right side panel frame, updating it to reflect live project state including unsaved edits.

#### Scenario: Preview updates after graph edits
- **WHEN** the user selects a map output or edits the graph in the material editor frame
- **THEN** the native right side panel renders the selected map output in a 2D preview and updates it to reflect the edit

#### Scenario: 2D preview keeps its preview resolution
- **WHEN** the project export resolution changes
- **THEN** the 2D map preview continues to render at its 256×256 preview target size

### Requirement: Show a lit PBR sphere preview
While editing a material, the material editor SHALL render a lit PBR sphere preview in the native Exo right side panel frame using the generated PBR maps, a bundled HDRI light source, and orbit controls, updating it to reflect live project edits.

#### Scenario: Sphere preview updates after graph edits
- **WHEN** the user edits the graph or the material's configured PBR maps change
- **THEN** the native right side panel renders a real-time lit PBR sphere using the generated PBR maps and updates it

#### Scenario: Sphere preview renders with bundled HDRI lighting
- **WHEN** the PBR sphere preview renders for a valid material
- **THEN** the sphere is lit using the bundled low-resolution Poly Haven HDRI environment without fetching lighting assets from the network at runtime

#### Scenario: Sphere preview reports unavailable lighting asset
- **WHEN** the bundled HDRI asset is missing or cannot be decoded
- **THEN** the PBR sphere panel shows an actionable error and does not fall back to WebGL or another rendering backend

## ADDED Requirements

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
The PBR sphere preview SHALL generate sphere maps at the project export resolution target (1k = 1024, 2k = 2048, 4k = 4096) when supported. If the requested target cannot be used, it SHALL fall back to 1024 when supported, and otherwise show an actionable error without lowering to another rendering backend.

#### Scenario: Follow the project export resolution
- **WHEN** the active project's export resolution is 2k and the WebGPU device supports 2048×2048 textures
- **THEN** the PBR sphere preview renders its generated maps at 2048×2048

#### Scenario: Fall back to 1k instead of failing
- **WHEN** the active project's export resolution is 4k but the WebGPU device cannot support 4096×4096 textures while 1024×1024 is supported
- **THEN** the PBR sphere preview renders at 1024×1024 and remains usable

#### Scenario: Re-render when export resolution changes
- **WHEN** the project export resolution changes between 1k, 2k, and 4k
- **THEN** the PBR sphere preview re-renders its generated maps at the new target subject to the device limits

#### Scenario: Report when 1k is unsupported
- **WHEN** the WebGPU device cannot support 1024×1024 sphere preview targets
- **THEN** the PBR sphere panel shows an actionable error and does not fall back to WebGL

### Requirement: Orbit the PBR sphere preview by dragging
The PBR sphere preview SHALL let users orbit the view around the sphere by dragging with pointer input. Orbiting SHALL update the sphere rendering without modifying the material project or its dirty state.

#### Scenario: Drag orbits the sphere
- **WHEN** the user presses the primary pointer on the sphere preview canvas and drags horizontally or vertically
- **THEN** the sphere view orbits in response to the drag direction and re-renders with the current PBR maps and HDRI lighting

#### Scenario: Release ends the orbit
- **WHEN** the user releases the pointer or the pointer is cancelled
- **THEN** orbiting stops, the last orientation remains visible, and the project content and dirty state are unchanged
