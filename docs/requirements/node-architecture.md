# node-architecture Requirements

## Purpose

Define the extension boundary between the Exo Material framework and its node types so nodes self-register, depend only on framework contracts, and ship as a separately built bundle that the framework loads without knowing built-in node types.

## Requirements

### Requirement: Enforce one-way node dependency direction
Framework code SHALL NOT import node modules or contain hardcoded logic keyed to built-in node type identifiers. Node modules SHALL depend on framework contracts and generic utilities, never the reverse, so the framework remains unaware of which node types exist.

#### Scenario: Framework has no node dependencies
- **WHEN** the architecture boundary check scans plugin source outside the node bundle, composition roots, and tests
- **THEN** it finds no imports of node-bundle modules and no hardcoded built-in node type identifiers used in framework behavior

#### Scenario: Node bundle depends on the framework
- **WHEN** a node module imports shared types, registration APIs, or generic utilities
- **THEN** those imports resolve to framework contracts or utilities and no framework module imports back from the node bundle

### Requirement: Self-register node extensions
Each built-in node module SHALL self-register its catalog definition and behavior with the framework registry when the node bundle loads, so adding a node does not require framework edits. Framework consumers SHALL read registered definitions and behavior from the registry.

#### Scenario: All built-in nodes register on bundle load
- **WHEN** the node bundle is evaluated
- **THEN** the registry contains every existing node type with its existing ID, label, category, ports, parameters, and defaults

#### Scenario: Duplicate registration is rejected
- **WHEN** a node module attempts to register a node type ID that is already registered
- **THEN** registration fails with an actionable error and the existing registration remains unchanged

#### Scenario: A new registered node is usable without framework changes
- **WHEN** a node module registers a definition and any required behavior and is included in the node bundle
- **THEN** catalog, validation, planning, preview, and export consumers recognize and use it through the registry without node-specific framework edits

### Requirement: Build and load a separate node bundle at startup
The production build SHALL emit the node bundle as a separate JavaScript chunk inside the plugin output. Editor and panel pages SHALL evaluate the node bundle during startup before parsing projects, validating graphs, rendering catalog or node cards, previewing, or exporting.

#### Scenario: Production build emits a separate node chunk
- **WHEN** the plugin production build runs
- **THEN** the emitted plugin output contains a JavaScript chunk for the node bundle distinct from framework entry chunks, and the editor and panel entries load it

#### Scenario: Nodes are registered before use
- **WHEN** the editor or panel page starts with a saved material project
- **THEN** all built-in node definitions and behaviors are registered before project parsing, validation, catalog rendering, preview rendering, or export begins

#### Scenario: Node bundle ships inside the plugin
- **WHEN** the plugin runs in the Exo shell
- **THEN** the node bundle is served from the plugin's own build output at startup without runtime discovery or loading of external node bundles

### Requirement: Drive output node rules from node capabilities
The framework SHALL discover output nodes and their singleton cardinality, blank-project default, validation codes, required inputs, ordered output slots, labels, default pixel values, export suffixes, and PBR channel roles from registered node capabilities and port metadata. Framework logic SHALL NOT hardcode a built-in output node type ID or map names.

#### Scenario: Output node cardinality validation is preserved
- **WHEN** a graph has zero output nodes or more than one output node
- **THEN** validation reports the existing missing or duplicate Material Output errors with their existing codes and messages, and one valid output node is accepted

#### Scenario: Blank project default comes from output capability
- **WHEN** the editor loads empty or whitespace-only project content
- **THEN** it creates one default output node at the existing position with default parameters derived from the registered output capability, while loading a saved project without an output node inserts nothing

#### Scenario: Preview and export slots follow output node metadata
- **WHEN** a valid graph is previewed or exported
- **THEN** the map selector order and labels, unconnected default pixels, export filename suffixes, and six metadata entries follow the output node's ordered port metadata and remain compatible with `ref/metadata.json`

#### Scenario: Another output-capable node uses the same framework rules
- **WHEN** a test node registers an output capability and ordered output ports through the public contract
- **THEN** singleton validation, blank-project defaults, slot selection, and export behavior apply to it without framework node-specific code

### Requirement: Generic material-port channel contract
The framework SHALL support a generic `material` port kind and material-channel metadata so nodes can provide material sources, bundle channels, unbundle channels, and consume material channels without framework node-type logic. Material ports SHALL declare channel-to-port bindings using PBR channel roles, and a node registration SHALL be able to provide a partial material source map (`PbrChannel` → `ResolvedImageSource`) for workspace material bundles. Framework planning SHALL follow material connections through those declared bindings and source hooks to concrete upstream texture endpoints or leaf sources, representing missing channels explicitly.

#### Scenario: Material source and bundle nodes are generic
- **WHEN** a node registers a material output with channel bindings, a material input with channel bindings, or a `materialSource` hook
- **THEN** preview, node preview, sphere, and export planning resolve material connections through the registry and port metadata without switching on built-in node type identifiers

#### Scenario: Missing material channels are explicit
- **WHEN** a material connection or binding has no producer for a requested channel
- **THEN** the resolver reports the channel as missing so consumers can either apply an optional default or surface an actionable error as appropriate

#### Scenario: Material Input and Compose/Decompose require no framework special cases
- **WHEN** Material Input, Compose Material, Decompose Material, and Material Output are registered through the material contract
- **THEN** their material sources, bundle/unbundle routing, channel consumption, validation, planning, preview, sphere, and export behavior follow the same generic contract

### Requirement: Node-owned evaluation and parameter actions
Registered node modules SHALL provide their own shader and uniform evaluation, workspace source resolution, and parameter action behavior through framework contracts. The framework SHALL execute those hooks generically for inline node previews, map previews, sphere map generation, and export.

#### Scenario: Built-in evaluation behavior is preserved
- **WHEN** any built-in procedural or source node is evaluated for node previews, map previews, sphere maps, or export
- **THEN** its existing shader output, parameter handling, Image Input path resolution, Material Input metadata and ARM channel resolution, and actionable error messages are preserved

#### Scenario: Framework dispatches by registered behavior
- **WHEN** a graph node is planned or rendered
- **THEN** the framework selects shader or source behavior from the node's registration rather than a hardcoded node type switch, and a registered node without a matching evaluation hook reports the existing unsupported-node error without rendering

#### Scenario: Parameter actions come from node metadata
- **WHEN** a Material Input node is rendered in the editor
- **THEN** its **Pick material…** action and metadata validation behavior are provided through the node's registered parameter action capability and generic framework UI and workspace picker services

#### Scenario: A new evaluator node needs no framework dispatch edits
- **WHEN** a new node module registers a shader or source hook
- **THEN** preview, sphere, and export paths execute that hook through the registry without framework edits

### Requirement: Preserve existing editor behavior and data compatibility
Moving built-in nodes into the node bundle SHALL preserve existing user-visible behavior, including schema v1 project data, catalog metadata, validation results, picker flows, previews, sphere rendering, export output, and the existing test suite.

#### Scenario: Existing projects and tests remain compatible
- **WHEN** existing schema v1 material projects are opened, edited, validated, previewed, and exported
- **THEN** no project schema, validation code or message, preview behavior, sphere behavior, export filename, or metadata structure changes, and existing tests pass without being weakened or removed

#### Scenario: Boundaries outside nodes stay unchanged
- **WHEN** the plugin is built and run after the refactor
- **THEN** `sdk/`, the plugin manifest and permissions, WebGPU-only rendering without fallback, and the export workspace write flow remain unchanged

### Requirement: Document the node architecture
The repository SHALL provide `docs/architecture.md`, linked from `README.md`, describing the framework/node boundary, node registration contract, node bundle build and startup loading, dependency rules, output-node capabilities, and how to add a node.

#### Scenario: Contributor locates architecture documentation
- **WHEN** a contributor reads `README.md`
- **THEN** it links to `docs/architecture.md`, and that document covers the framework/node boundary, registration contract, bundle layout and loading order, dependency rules, and capability-driven output-node rules

#### Scenario: Adding a node is documented end to end
- **WHEN** a contributor follows the architecture guide to add a node
- **THEN** the guide identifies where the node module belongs, how it self-registers and declares capabilities, how it enters the node bundle, and which tests and repository checks must pass
