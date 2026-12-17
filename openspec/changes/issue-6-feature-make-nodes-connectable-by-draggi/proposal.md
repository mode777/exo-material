# Proposal

## Why

Connections between nodes are currently created only by clicking an output port and then clicking an input port. Direct drag-to-connect from a port, with a live pending wire and immediate compatibility feedback, makes graph authoring faster and matches the interaction users expect from node editors such as Blender. Existing wires are also not directly selectable or deletable in the graph canvas, so removing a mistake requires finding its row in the sidebar list.

## What Changes

- Add drag-to-connect from ports in both directions: drag from an output port to an input port, or from an input port to an output port.
- Show a pending wire from the dragged port that follows the pointer, snaps to a hovered opposite-direction port, and is cancelled on Escape or when released on empty canvas.
- Evaluate candidate targets with the existing connection validation (port-kind mismatch, Map Output kind mismatch, duplicate connections, and cycles) and show a forbidden state with a visible icon/cursor when the hovered target cannot accept the connection; dropping there does not change the project.
- Make existing wires selectable by clicking them, highlight the selected wire, and delete the selected connection with Delete/Backspace (primary) or a toolbar remove control, while ignoring destructive key presses while the user is typing in an editable control.
- Keep click-to-connect as a keyboard-accessible fallback, keep the existing Connections sidebar remove buttons unchanged, and keep the project schema v1, node catalog, validation rules, and manifest permissions unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `material-editor`: Add drag-to-connect interactions with pending-wire and forbidden-target feedback, plus selectable/highlightable connections with Delete/Backspace and toolbar removal.

## Impact

Affected code is limited to the graph editor UI (`plugin/src/components/GraphEditor.tsx`, `plugin/src/components/NodeCard.tsx`, `plugin/src/styles.css`, and layout helpers if needed) and its component tests. Connection creation and validation continue to use the existing `addConnection`/`checkNewConnection` and `removeConnection` functions in `plugin/src/graph/project.ts`. No changes to `sdk/`, project schema, manifest permissions, rendering, export, or the existing Connections list behavior.
