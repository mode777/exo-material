# Spec Delta

## MODIFIED Requirements

### Requirement: Provide the v1 node catalog

The material editor SHALL provide procedural generator, image input, Material Input, filter/blend/color-ramp, math/channel, and Material Output nodes.

#### Scenario: Author with the node catalog

- **WHEN** the user builds a material graph
- **THEN** the catalog exposes procedural generators (noise, Voronoi, gradients, patterns), image inputs, Material Input, filters/blends/color ramps, math/channel operations, and a Material Output node with typed inputs for Base Color / Diffuse, Normal (OpenGL), Roughness, Metalness, AO, and Height / Displacement

#### Scenario: Map Output is no longer offered

- **WHEN** the user opens the node catalog in the editor
- **THEN** the legacy Map Output (`map-output`) node type is not listed, and the Material Output node is the only output node type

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

### Requirement: Export the PBR map set

When the user starts an export, the material editor SHALL render and write the Material Output node's six PBR map slots into the sibling export folder in PBR map order, using unchanged file naming, resolution, and format settings.

#### Scenario: Export configured maps

- **WHEN** the user starts an export for a valid material project
- **THEN** the material editor writes the Base Color / Diffuse, Normal (OpenGL), Roughness, Metalness, AO, and Height / Displacement map files into the sibling export folder in PBR order, with connected maps rendered from their graphs and unconnected optional slots rendered with default map values

## ADDED Requirements

### Requirement: Introduce a Material Output node

The material editor SHALL provide a Material Output node type (`material-output`) with typed input ports for Base Color / Diffuse (`color`, required), Normal (OpenGL) (`normal`), Roughness (`gray`), Metalness (`gray`), AO (`gray`), and Height / Displacement (`gray`). It SHALL have no output ports and no map selector parameter.

#### Scenario: Connect different map types

- **WHEN** the user connects a color source to Base Color / Diffuse, a normal source to Normal (OpenGL), and grayscale sources to Roughness, Metalness, AO, and Height / Displacement
- **THEN** each connection is accepted and the graph validates with no errors

#### Scenario: Reject incompatible map types

- **WHEN** the user attempts to connect a grayscale output to Base Color / Diffuse or a color output to Normal (OpenGL)
- **THEN** the connection is rejected with an actionable type error

#### Scenario: Mixed sources on one output node

- **WHEN** the user connects outputs from procedural nodes, Material Input nodes, and image inputs to different ports on the same Material Output node
- **THEN** all type-compatible ports can be connected independently on that single node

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

For preview and export, an unconnected optional Material Output map input SHALL use a constant default map: flat tangent-space Normal, mid-gray Roughness, black Metalness, white AO, and mid-gray Height. Connected maps SHALL override their defaults.

#### Scenario: Sphere preview uses defaults for missing optional maps

- **WHEN** the Material Output node has Base Color / Diffuse connected and optional maps unconnected
- **THEN** the PBR sphere preview uses the connected Base Color / Diffuse and the default flat Normal, mid-gray Roughness, black Metalness, and white AO without reporting missing optional map errors

#### Scenario: Export uses defaults for missing optional maps

- **WHEN** the user exports a valid material whose Material Output node has Base Color / Diffuse connected and optional maps unconnected
- **THEN** the export writes Base Color / Diffuse plus Normal, Roughness, Metalness, AO, and Height files rendered from their defaults, with unchanged suffixes and six entries in `metadata.json`

#### Scenario: Connected map replaces its default

- **WHEN** the user connects a graph to an optional map input such as Roughness
- **THEN** the sphere preview and export use the connected Roughness result instead of the default value
