# Spec Delta

## ADDED Requirements

### Requirement: Show inline node previews for texture-output nodes

Every catalog node whose definition has at least one output port of kind `color`, `gray`, or `normal` SHALL render an inline preview inside its node card between the header and the port rows, spanning the card width, without requiring the node to be connected to a Map Output.

#### Scenario: Show a preview without a Map Output connection

- **WHEN** the graph contains a texture-output node such as Noise, Mix, or Math whose required inputs are satisfied and no Map Output node is connected to it
- **THEN** that node's card shows an inline preview between its header and port rows, filling the card width, without requiring a Map Output node

#### Scenario: Omit previews on nodes without texture outputs

- **WHEN** the graph contains a Map Output node or an unknown node type
- **THEN** its card renders no inline preview area and keeps its existing card geometry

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
