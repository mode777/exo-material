# material-editor Specification

## Purpose
A node-based Exo plugin for authoring PBR materials and exporting their texture maps and metadata.

## Requirements

### Requirement: Open material projects
When a user opens a `*.material.json` file in Exo, the material editor SHALL mount its frame editor and load and display the saved node graph.

#### Scenario: Open a saved material project
- **WHEN** a user opens a `*.material.json` file in the Exo workspace
- **THEN** the material editor mounts a frame editor and displays the saved node graph

### Requirement: Save graph edits
When the user saves a material project, the material editor SHALL send the current graph through the Exo save handler and reflect the save result in dirty state.

#### Scenario: Save succeeds
- **WHEN** the user saves an edited material project and the Exo shell accepts the save
- **THEN** the current graph is written to the `*.material.json` file and the tab's dirty state clears

#### Scenario: Save conflict preserves the buffer
- **WHEN** a save conflicts with an external change or the Exo shell reports a save failure
- **THEN** the tab remains dirty and the unsaved buffer stays intact

### Requirement: Provide the v1 node catalog
The material editor SHALL provide procedural generator, image input, Material Input, filter/blend/color-ramp, math/channel, and map output nodes.

#### Scenario: Author with the node catalog
- **WHEN** the user builds a material graph
- **THEN** the catalog exposes procedural generators (noise, Voronoi, gradients, patterns), image inputs, Material Input, filters/blends/color ramps, math/channel operations, and PBR map outputs for Base Color/Diffuse, Normal (OpenGL), Roughness, Metalness, AO, and Height/Displacement

### Requirement: Expose a material folder as a stack and individual map outputs
When a Material Input node references a workspace material folder containing `metadata.json` and map images, the material editor SHALL expose the full map stack and individual maps/channels as connectable image outputs.

#### Scenario: Resolve a material folder
- **WHEN** a Material Input node references a workspace folder containing `metadata.json` and map images
- **THEN** the material editor exposes the full map stack and individual maps/channels as image outputs that can be connected to graph nodes

#### Scenario: Decode packed ARM channels
- **WHEN** the material metadata references a packed ARM map
- **THEN** the Material Input exposes AO from the red channel, Roughness from the green channel, and Metalness from the blue channel

### Requirement: Validate graph and sources before rendering or export
If a graph or Material Input source is incomplete or invalid, then the material editor SHALL report the problem and block export.

#### Scenario: Invalid graph blocks export
- **WHEN** the graph has missing outputs, type-incompatible connections, cycles, or other structural validation errors and the user starts an export
- **THEN** the material editor reports the validation problems to the user and blocks export

#### Scenario: Unreadable material source blocks export
- **WHEN** a Material Input source has missing or unreadable metadata or map files and the user starts an export
- **THEN** the material editor reports an actionable error and blocks export

### Requirement: Show 2D map previews
While editing a material, the material editor SHALL render the selected map output in a 2D preview in the right side panel.

#### Scenario: Preview updates after graph edits
- **WHEN** the user selects a map output or edits the graph
- **THEN** the right side panel renders the selected map output in a 2D preview and updates it to reflect the edit

### Requirement: Show a lit PBR sphere preview
While editing a material, the material editor SHALL render a lit PBR sphere preview in the right side panel using the generated maps.

#### Scenario: Sphere preview updates after graph edits
- **WHEN** the user edits the graph or the material's configured PBR maps change
- **THEN** the right side panel renders a real-time lit PBR sphere using the generated PBR maps and updates it

### Requirement: Require WebGPU and report unsupported environments
If WebGPU is unavailable or device initialization fails, then the material editor SHALL display an actionable error state without falling back to another rendering backend.

#### Scenario: Report an unsupported environment
- **WHEN** `navigator.gpu` is unavailable, no adapter is returned, or WebGPU device initialization fails
- **THEN** the material editor shows an actionable unsupported or error state and does not fall back to WebGL or another rendering backend

#### Scenario: Render with WebGPU
- **WHEN** WebGPU is available and device initialization succeeds
- **THEN** preview rendering and map generation run on WebGPU

### Requirement: Export the PBR map set
When the user starts an export, the material editor SHALL render and write the configured PBR map images into the sibling export folder.

#### Scenario: Export configured maps
- **WHEN** the user starts an export for a valid material project
- **THEN** the material editor renders and writes each configured PBR map output (Base Color/Diffuse, Normal (OpenGL), Roughness, Metalness, AO, and Height/Displacement) into the sibling export folder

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
