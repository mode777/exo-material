# Proposal

## Why

In the Exo frame editor the node canvas renders as a tiny strip instead of filling the available editor area, making the graph effectively unusable (issue #40). The editor layout currently relies on a percentage-height chain that does not reach the page mount root, so the flex column collapses before `.graph-canvas` can claim the remaining space.

## What Changes

- Make the editor page mount root, app shell, editor frame, graph editor, and graph canvas propagate the available viewport height so the node canvas expands to fill all remaining space after fixed editor chrome (toolbar and alert/hint rows).
- Keep the canvas bounded to the editor frame in width and height so it adapts when the frame or window is resized and never grows with node count or node positions.
- Remove the narrow-layout fixed-height canvas fallback that pins the canvas to a short strip; at narrow widths the canvas remains bounded to the editor frame and usable through its own pan and zoom.
- Preserve existing node coordinates, pan/zoom behavior, node editing interactions, Exo shell integration, and the Material side-panel layout.
- Do not change project schema, manifest permissions, WebGPU rendering, previews, export behavior, or theme tokens.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `material-editor`: Clarify and strengthen the bounded node canvas viewport requirement so the canvas fills the editor frame's available width and height at all supported sizes and resizes with the frame, while remaining bounded to the frame and not growing with graph content.

## Impact

Affected code is limited to editor layout styling in `plugin/src/styles.css` and, if needed, the editor mount markup in `plugin/src/components/MaterialEditorApp.tsx` or `plugin/editor.html`. No changes to `sdk/`, the plugin manifest or permissions, project schema v1, graph layout constants, pan/zoom logic, WebGPU previews, or export output.
