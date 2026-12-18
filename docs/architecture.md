# Node Architecture

Exo Material keeps the framework unaware of built-in node types. Nodes are
self-registering extensions that depend on framework contracts and generic
utilities; framework modules never import node modules or hardcode built-in
node type identifiers.

## Framework and node boundary

- **Framework**: production source under `plugin/src/` outside `plugin/src/nodes/*`
  and the composition roots. It owns the project schema, validation, planning,
  WebGPU pipelines, rendering, export, shell integration, and generic UI.
- **Node bundle**: `plugin/src/nodes/**`. Every built-in node lives here,
  including Image Input, Material Input, and Material Output. Material-only
  helpers (Poly Haven metadata parsing, ARM channel resolution, material folder
  picker validation) also live in the bundle because they implement Material
  Input behavior.
- **Composition roots**: `plugin/src/editor.tsx` and `plugin/src/panel.tsx` may
  import both framework modules and the node bundle so startup can compose
  them. They contain no node-specific logic.

Framework shared contracts live in:

- `plugin/src/framework/nodeContract.ts`: `NodeRegistration`, capability/port/action
  metadata types, shader/source/material-source/action hook interfaces, and
  workspace services.
- `plugin/src/framework/nodeRegistry.ts`: active registry, `registerNode`,
  `getNodeRegistration`, `getNodeDefinition`, `listNodeDefinitions`, and
  isolated/reset registry helpers for tests.
- `plugin/src/framework/nodeUtils.ts`: generic parameter, path, and port-kind
  resolution helpers shared by framework modules and nodes.
- `plugin/src/framework/workspacePicker.ts`: generic shell picker error mapping
  and file-selection helper consumed by parameter action handlers.
- `plugin/src/framework/materialChannels.ts`: generic material-channel resolver
  used by validation, preview, node preview, sphere, and export planning. It uses
  the shared `resolvePortKind` helper to classify texture and material ports.
- `plugin/src/framework/outputNode.ts`: generic output-node and output-slot
  discovery consumed by project defaults, validation, preview, sphere, and
  export code.
- `plugin/src/framework/nodeChunkValidation.ts`: pure production-build chunk
  validation used by the Vite build assertion.

## Dependency rules

1. Framework production modules must not import anything under `plugin/src/nodes/`.
2. Framework production modules must not hardcode built-in node type identifiers
   in comparisons, call arguments, switch cases, or node registrations. Category
   declarations may use identifiers that collide with a node type (for example
   `math`); those locations are explicitly allowlisted by the architecture test.
3. Node modules may import each other under `plugin/src/nodes/`, the permitted
   framework contract/utility modules (`framework/nodeContract`,
   `framework/nodeRegistry`, `framework/nodeUtils`, `framework/workspacePicker`),
   and no other framework internals or external packages.
4. Consumers resolve definitions and behavior from the registry at operation
   time; they do not cache a built-in node list at import time.
5. `plugin/src/architecture.test.ts` enforces these rules with the TypeScript
   parser and includes negative fixtures for the scanner.

## Registration lifecycle and extension contract

Opening the node bundle runs each node module's top-level `registerNode(...)`
call. `registerNode` validates that the registration has a non-empty definition
type, rejects duplicate type IDs with an actionable error without overwriting the
existing registration, and preserves insertion order.

```ts
import type { NodeRegistration } from '../framework/nodeContract'
import { registerNode } from '../framework/nodeRegistry'

const registration: NodeRegistration = {
  definition: {
    type: 'example',
    label: 'Example',
    category: 'generator',
    description: 'Example node.',
    inputs: [],
    outputs: [{ id: 'out', label: 'Output', kind: 'gray' }],
    params: [
      { key: 'scale', label: 'Scale', type: 'number', defaultValue: 8 },
    ],
  },
  shader: ({ params, portId, resolution }) => {
    // Return the node's WGSL fragment body and packed uniform buffer.
    // The framework owns the vertex shader, Params uniform struct, texture
    // declarations, bind groups, and render pipelines.
    return {
      fragmentBody: '@fragment fn fs(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> { return vec4<f32>(1.0); }',
      uniforms: new Float32Array(16),
    }
  },
  source: async ({ nodeId, portId, params, workspace }) => ({
    path: '/workspace/image.png',
    channel: 'r',
  }),
  paramActions: {
    choose: async ({ node, param, services }) => {
      const selected = services.requestFiles
        ? await services.requestFiles({ multiple: false })
        : []
      if (selected.length === 0) return { status: 'cancelled' }
      void node
      void param
      return { status: 'selected', patch: { folder: selected[0] } }
    },
  },
}

registerNode(registration)
```

A registration includes:

- **`definition`**: the existing `NodeDefinition` metadata (type, label,
  category, description, inputs, outputs, params, and optional output-node
  capability). Framework catalog, validation, and editor menus read this through
  the registry.
- **`shader`** (optional): receives `{ params, portId, resolution, inputs }` and
  returns `{ fragmentBody, uniforms }`. `inputs` is the step's input-binding map
  (`portId` → texture key or `null` for an unconnected optional input), so hooks
  can emit constant defaults when an optional input has no texture binding. The
  framework wraps the fragment with its common vertex shader, `Params` uniform
  struct, texture declarations, and pipeline dispatch. Node shader pipelines are
  created with explicit bind group and pipeline layouts owned by the framework
  covering the uniform binding (`binding(0)`), the sampler (`binding(1)` when
  inputs exist), and every declared input texture (`binding(2..N+1)`) in
  definition order, including statically unused params and optional unconnected
  inputs. Node shader pipelines must not rely on `layout: 'auto'`, because
  WebGPU auto layouts omit bindings that the generated WGSL does not statically
  reference. The shared layout helpers live in
  `plugin/src/webgpu/shaderGen.ts` and are used by preview, node preview, sphere
  map generation, and export.
- **`source`** (optional): receives `{ nodeId, portId, params, workspace }`,
  where `workspace` is the framework workspace text-reader contract, and returns
  `{ path, channel? }` for a leaf workspace image source. The framework keeps
  image reading, MIME detection, decoding, texture upload, channel selection, and
  rendering.
- **`materialSource`** (optional): receives `{ nodeId, portId, params, workspace }`
  for a `material` output port and returns a partial `PbrChannel` →
  `ResolvedImageSource` map for a workspace material bundle. Missing channels
  are omitted rather than throwing, allowing optional consumers to fall back to
  defaults; the framework renders each returned channel like a workspace image
  source.
- **`paramActions`** (optional): keyed handlers referenced by
  `ParamDefinition.action`. The framework renders a generic action button and
  invokes the handler with framework-provided workspace picker and text-reader
  services. A handler returns `{ status: 'selected', patch }`,
  `{ status: 'cancelled' }`, or `{ status: 'error', error }`.

A node is evaluable when its registration has a `source`, `materialSource`, or
`shader` hook and the requested output port exists, or when an output port is
routed through material channel bindings. Otherwise planning reports the
existing unsupported-node error without rendering.

## Parameter-driven port kinds

`PortDefinition.kind` may be `'any'` with an optional `kindFromParam` naming a
select parameter on the same node definition. `resolvePortKind` in
`plugin/src/framework/nodeUtils.ts` resolves static kinds directly and resolves
`'any'` ports from the named select parameter's node value, falling back to the
select parameter's default value and then to `'any'` when the metadata, value, or
option is unknown or invalid. Dynamic ports are resolved per node instance with
that node's params and the registered definition.

The shared resolver drives every port-kind consumer: connection validation in
`plugin/src/graph/validate.ts`, catalog texture-output and previewability checks
in `plugin/src/graph/catalog.ts`, material-channel classification in
`plugin/src/framework/materialChannels.ts`, node-card port-dot kind classes, and
node-preview planning. For example, the Mix (`mix`) node declares its `A`, `B`,
and `Output` ports as `kind: 'any'` with `kindFromParam: 'dataType'`, so its
ports resolve to `color`, `gray`, or `normal` from the selected Data Type while
its optional `Factor` input stays `gray`.

## Material port and channel contract

`PortKind` includes `material`, and `NodeCategory` includes `material`.
Connection validation only accepts `material` outputs to `material` inputs and
rejects `material` against `color`, `gray`, or `normal` in either direction with
the existing mismatch error.

Port metadata adds `materialChannels?: Partial<Record<PbrChannel, string>>` to
declare channel-to-port bindings on material ports:

- A **material output** port can map each PBR channel to an input port on the
  same node (for example Compose Material's inputs), so resolving a channel
  follows that input's connection to an upstream texture endpoint.
- A **material input** port can map each PBR channel to an output port on the
  same node (for example Decompose Material's outputs), so consuming an output
  resolves the bound channel from the connected material source.
- A **material input** on an output node can map channels to its individual map
  slots (for example Material Output's `material` input); validation uses those
  bindings to satisfy required slots and reject mixing the material input with
  any bound individual map connection.
- A material output port without bindings resolves through a registration's
  `materialSource` hook when present, producing a partial workspace bundle.

`plugin/src/framework/materialChannels.ts` resolves a `(material source, PbrChannel)`
pair generically into one of three explicit outcomes: a concrete upstream
texture endpoint `(nodeId, portId)`, a bundle leaf descriptor for a
`materialSource` hook, or an explicit missing channel with an actionable message.
Preview, node-preview, sphere, and export planners use the resolver so material
connections produce the same steps and `ResolvedImageSource` handling as direct
connections; bundle steps carry a `materialChannel` and are keyed by node, port,
and channel. Renderers resolve each bundle step through the registration hook,
fall back to the existing neutral defaults for absent optional channels, and
surface actionable errors for missing Base Color or consumed Decompose channels.

Material Output's definition carries the extra `material` input alongside its
six PBR map slots. `outputNode.ts` excludes non-texture material inputs from
ordered output slots, so preview options, sphere maps, export filenames,
metadata, and schema v1 project data are driven from the same six port metadata
entries. A connected material input supplies slots whose channel resolves, while
missing optional channels remain absent so existing `defaultRgba` defaults apply.

The built-in material nodes live in the node bundle: Material Input declares a
`material` output and `materialSource` hook; Compose Material
(`compose-material`) declares input-to-output channel bindings; Decompose
Material (`decompose-material`) declares output-bound channel bindings; and
Material Output carries the consumer input and slot bindings. They self-register
in `plugin/src/nodes/index.ts` and appear under the Material toolbar category.

## Output-node capabilities and port metadata

Output-node behavior is capability-driven. A definition declares
`outputNode`:

```ts
outputNode: {
  singleton: true,
  defaultOnBlank: { x: 320, y: 60 },
  missingCode: 'missing-material-output',
  duplicateCode: 'duplicate-material-output',
}
```

Ordered output slots come from the definition's input ports. Port metadata adds:

- `defaultRgba?: readonly [number, number, number, number]` for unconnected
  default pixels in preview, sphere, and export paths.
- `exportSuffix?: string` for exported map filenames and metadata.
- `pbrChannel?: 'baseColor' | 'normal' | 'roughness' | 'metalness' | 'ao' | 'height'`
  for PBR rendering roles such as sphere channel selection.

Material Output's definition carries all six existing slots, labels, kinds,
optional flags, default RGBA values, export suffixes, PBR channel roles, and the
existing blank-project placement and validation codes. Project defaults
(`createEmptyProject`), validation cardinality/errors, preview labels/options,
sphere channel selection, unconnected default pixels, export filenames,
metadata keys/labels, and export iteration all read from the registered output
definition rather than switching on a built-in type. If no output capability is
registered, generic missing-output validation and preview/export errors apply.

## Node bundle build and startup loading

All modules under `plugin/src/nodes/` are grouped into a separate Vite `nodes`
chunk via `build.rollupOptions.output.manualChunks` in `plugin/vite.config.ts`.
`plugin/src/editor.tsx` and `plugin/src/panel.tsx` statically import
`./nodes` at the top of their module before framework startup, so ES module
evaluation registers every built-in node before project parsing, validation,
catalog rendering, preview rendering, or export begins.

The plugin is internal to the build: the node bundle ships inside the plugin
output and is served from the plugin's own build assets at startup. There is no
runtime discovery or loading of external node bundles.

A small Vite build-time assertion plugin runs `validateNodeChunkBundle` against
the emitted chunks. `npm run build` fails if the separate node chunk is missing,
if built-in node modules are bundled into an entry or split across chunks, if an
expected built-in node module is absent from the node chunk, or if the editor or
panel entry does not load the node chunk.

## Adding a node

1. Create a module under `plugin/src/nodes/` (for example
   `plugin/src/nodes/myNode.ts`) that defines a `NodeRegistration` and calls
   `registerNode(registration)` at module scope.
2. Declare the catalog definition in the registration: unique `type`, `label`,
   `category`, `description`, typed `inputs`/`outputs`, and `params` with
   defaults. Use generic metadata fields (`defaultRgba`, `exportSuffix`,
   `pbrChannel`, `action`, `outputNode`, `materialChannels`) instead of
   framework switches when the node needs framework behavior.
3. Provide behavior through the contract hooks: a `shader` hook for WGSL fragment
   generation and uniform packing, a `source` hook for workspace leaf sources, a
   `materialSource` hook for workspace material bundles, or `paramActions` for
   parameter picker actions. Import only permitted framework
   contracts/utilities and sibling node modules.
4. Add a side-effect import for the new module to `plugin/src/nodes/index.ts` in
   the desired catalog order. No framework file should need edits to recognize or
   evaluate the node.
5. Add tests covering the registered definition, hook behavior, and any
   capability metadata. Existing architecture and bundle tests will cover the
   new module's boundary and production chunk placement.
6. Run the repository checks:

```bash
bash scripts/factory/checks.sh
# or individually:
npm test
npm run lint
npm run typecheck
npm run build
```

`bash scripts/factory/checks.sh` runs `npm test`, `npm run lint`,
`npm run typecheck`, and the production build (`tsc --noEmit && vite build`),
including the node chunk assertion.
