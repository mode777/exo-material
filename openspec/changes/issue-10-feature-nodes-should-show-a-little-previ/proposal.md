# Proposal

## Why

While compositing materials, the graph gives no visual feedback for a node until it is wired through a Map Output and shown in the side panel. A small inline preview on each node shows what that node currently produces, speeding up authoring and debugging without changing the material graph.

## What Changes

- Show an inline preview inside each node card that has at least one texture map output (`color`, `gray`, or `normal`), positioned between the header and the port rows and spanning the card width.
- Composite multi-output nodes (Material Input and Channel Split) into a single preview that shows every output, rather than adding per-port previews or selectable tabs.
- Show a neutral placeholder in the reserved preview area when a node's output cannot be evaluated (for example unconnected required inputs, invalid or unreadable source, cycles, or unsupported/unknown nodes), without raising blocking editor alerts.
- Render previews lazily on a dedicated lower-resolution WebGPU path (128×128 versus the 256×256 map preview), only for nodes visible in the graph viewport, debounced after edits settle, skipped while dragging, and rendered sequentially.
- Cache preview results in memory keyed by node identity, node type, params, and the reachable upstream subgraph/source state, invalidating affected entries on relevant edits; never persist previews or change the project schema.
- Shift wire endpoints and node card layout for previewable nodes so the preview occupies the card above the ports while ports and wires remain aligned.
- Leave map previews, PBR sphere preview, export behavior, manifest permissions, and project schema v1 unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `material-editor`: Add cached, lazily evaluated inline node previews on preview-capable nodes, with placeholders on failure and layout/wire alignment for the inline preview area.

## Impact

Affected code is limited to node card rendering and layout (`plugin/src/components/`), graph editor preview scheduling, a new node-preview planning/rendering path under `plugin/src/webgpu/` that reuses shader generation and workspace source resolution, and theme styling in `plugin/src/styles.css`. No changes to `sdk/`, the plugin manifest or permissions, project schema, map preview/sphere panels, or export output.
