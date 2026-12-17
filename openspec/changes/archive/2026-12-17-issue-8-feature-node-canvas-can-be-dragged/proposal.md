# Proposal

## Why

The node canvas currently shares scrolling with the surrounding editor page, so moving around a graph also moves the header, toolbar, and side panel. Users need a bounded canvas viewport that pans and zooms the graph independently while the rest of the editor stays fixed.

## What Changes

- Make the node canvas fill the available graph panel area as a bounded viewport with its own pan/zoom transform; the header, graph toolbar, and side panel remain outside the transformed surface and do not scroll with graph content.
- Add panning via an explicit Pan tool, middle-mouse drag, and holding Space while dragging; add zooming via an explicit Zoom tool, toolbar Zoom in/Zoom out controls, and the mouse wheel toward the pointer.
- Add explicit toolbar controls for selecting the Pan and Zoom tools plus Reset/Fit-to-view, with visible active states and accessible labels.
- Keep the pan/zoom view as ephemeral UI state that does not change the project schema, dirty state, or saved node coordinates; node dragging, selection, ports, inputs, and material picking remain accurate at any pan/zoom.
- Preserve theme tokens and key interactions (left-click editing, Spacebar ignored while editing form controls) and keep narrow-width layout usable.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `material-editor`: Add independent node-canvas viewport panning and zooming with explicit toolbar tools while preserving graph editing, project schema, and shell theme behavior.

## Impact

Affected code is limited to the graph editor UI components, canvas transform/layout helpers, keyboard and pointer interaction handling, and editor styles (`plugin/src/components/GraphEditor.tsx`, `NodeCard.tsx`, `graphLayout.ts`, `plugin/src/styles.css`, and related tests). No changes to `sdk/`, project schema v1, session/dirty tracking, serialization, previews, export, manifest permissions, or WebGPU rendering.
