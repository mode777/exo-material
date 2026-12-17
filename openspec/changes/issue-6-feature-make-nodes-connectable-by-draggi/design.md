# Design

## Context

See `proposal.md` for motivation and `specs/material-editor/spec.md` for the behavior contract.

The graph editor is a custom React view in `plugin/src/components/GraphEditor.tsx` that renders absolutely positioned HTML `NodeCard` components over an SVG wire layer. Wire paths are computed from `plugin/src/components/graphLayout.ts` (`NODE_WIDTH`, `portCenterY`). Connections are created today by clicking an output port (`pending` state), then clicking an input port; `handlePortClick` calls `addConnection` from `plugin/src/graph/project.ts`, which validates through `checkNewConnection` (`portConnectionError` for port existence/direction/kind and Map Output kind, then duplicate and cycle checks). Connections are removed through `removeConnection` either from the Connections sidebar in `MaterialEditorApp.tsx` or implicitly when a node is deleted.

The SVG wire layer currently has `pointer-events: none`, so wires are neither selectable nor clickable. Ports are `<button>` elements inside node cards, and node cards select on `mousedown`; the node header owns node dragging with window `mousemove`/`mouseup` listeners. The graph canvas scrolls, while the SVG is a fixed-size `1800x1200` layer in canvas content coordinates.

## Goals / Non-Goals

**Goals:**

- Add drag-to-connect in both directions with a pending wire anchored at the dragged port and following the pointer.
- Reuse the existing connection validation as the single authority for valid and forbidden targets, including port-kind mismatch, Map Output kind mismatch, duplicate connections, and cycles.
- Make existing wires click-selectable and visually highlighted, with Delete/Backspace deletion (primary) and a toolbar remove control, while preserving editing in node parameter controls.
- Preserve the existing click-to-connect workflow, keyboard accessibility of port buttons, schema v1 connectivity model, and sidebar Remove buttons.

**Non-Goals:**

- Changing connection validation rules, single-input semantics, or project schema v1 data (`nodes`, `connections`, `exportSettings`).
- Detaching or moving an existing connection by dragging its endpoint or re-routing wires.
- Box selection, multi-select, connection copy/paste, undo/redo, or touch/stylus-specific gestures.
- New manifest permissions, SDK changes, dependency additions, or visual redesign of nodes and the sidebar.

## Decisions

### Keep click-to-connect and drag-to-connect as separate interaction states

Retain the existing `pending` state and port `onClick` flow for click-to-connect. Add a separate connection-drag state that starts from a port's `mousedown` (primary button only) and uses window `mousemove`/`mouseup` listeners, matching the existing node-drag pattern and working with jsdom mouse events in tests.

To avoid breaking click-to-connect, a port `mousedown` only records a potential drag. The active drag state (pending wire, forbidden feedback) begins after the pointer moves beyond a small threshold (about 4 px). If the pointer is released before crossing the threshold, drag tracking is discarded and the port's normal `click` handler performs click-to-connect. Once a drag is active, the subsequent click is suppressed so it cannot toggle click-pending state after connecting. Port `mousedown` stops propagation and prevents default so selecting or moving the node and text selection do not interfere. Starting a drag clears any click-pending selection and old error message.

Alternatives considered: HTML5 drag-and-drop events (poor coordinate and pointer-target control, awkward testing) and refactoring click-to-connect onto `mousedown`/`mouseup` only (would risk breaking keyboard activation, which fires `click`). Using pointer events was not necessary because touch gestures are a non-goal and the existing node drag uses mouse events; mouse listeners also work with current component tests.

### Model pending wire geometry in canvas coordinates

Track the dragged port (`nodeId`, `portId`, `direction`), pointer position in canvas coordinates, hovered target port, and its validation result. Convert client coordinates using the canvas element ref's `getBoundingClientRect()` plus `scrollLeft`/`scrollTop`, matching the coordinate space used for node positions and wire paths. Use the existing node positions map and `graphLayout.ts` constants to compute port anchors (`x` for input ports, `x + NODE_WIDTH` for outputs, `y + portCenterY(portIndex)`), so pending wires align with committed wires.

Render the pending wire in the existing SVG layer from the dragged port anchor to the pointer or snapped target anchor. When dragging from an input, draw the curve from the free/target output end toward the dragged input anchor so the cubic orientation matches a normal source-to-target wire.

### Resolve drop targets from event targets and reuse validation

Annotate port buttons with data attributes for node id, port id, and direction (or pass handlers that provide them) and resolve a hovered/dropped port from `event.target.closest(...)` on `mousemove`/`mouseup` events. The pending wire overlay remains non-interactive so ports, not the wire, receive pointer events. On `mouseup`, prefer the resolved release target and fall back to the last hovered target; clear hover state when the pointer leaves ports. Add a window `blur` cancel alongside Escape so a drag cannot remain stuck if the window loses focus.

A same-direction target is always forbidden. Opposite-direction ports are normalized to `from` (output) and `to` (input) and checked with the existing `checkNewConnection(project, from, to)`, which already covers port kind, Map Output map kind, duplicates, and cycles; node/port existence checks remain in `portConnectionError`. On release over a valid target, call `addConnection` and apply `result.project` through `onChange` only on success. On forbidden release, do not change the project and display the validation error in the existing `role="alert"` message area (with an explicit message for a same-direction target).

### Show a forbidden state with existing theme tokens

While hovering a forbidden target, mark the pending wire and hovered port as invalid and show a visible blocked icon (for example a `⊘` marker in the overlay or on the target) plus a `not-allowed` cursor. Compatible targets omit the forbidden state and snap the pending wire endpoint to the port. Style all new states with existing `--exo-*` tokens (for example `--exo-danger`, `--exo-focus`, `--exo-accent`) and keep stable data attributes/classes so tests can assert valid, invalid, and selected states without relying on exact colors.

### Give wires a separate hit area for selection

Keep the SVG layer non-interactive for background clicks by leaving `.graph-wires` at `pointer-events: none`, and render each connection as a group containing a transparent, wider hit path with `pointer-events: stroke` plus the existing visible path. A click on the hit path selects the connection id and stops propagation; the canvas background mousedown continues to clear selections. Style the selected visible wire with a thicker stroke/contrasting `--exo-*` token so it is visibly distinct from nodes (which use `.node-card.selected`).

Connection selection state lives in `GraphEditor` alongside the toolbar remove control. An effect clears `selectedConnectionId` when the connection id is no longer present in `project.connections`, covering sidebar removal, node deletion, and external reloads.

### Delete selected wires via guarded keyboard shortcut and toolbar

When a connection is selected, show a toolbar button uniquely named for the selected connection removal (for example **Remove selected connection**) that removes it with `removeConnection` and clears selection. Add a window `keydown` effect for `Delete` and `Backspace`: when a connection is selected, the event target is not an editable control (`input`, `select`, `textarea`, or `contentEditable`), and no modifier key is required, prevent default, remove the selected connection, mark the project dirty through `onChange`, and clear selection. With no selected connection the handler does nothing. Node parameter inputs therefore keep their normal Backspace/Delete editing behavior. The existing Connections sidebar Remove buttons and their labels remain unchanged.

## Risks / Trade-offs

- [A normal port click may be misread as a drag or vice versa] → Use a small movement threshold before activating drag state, suppress click only after a drag activates, and add tests covering click-to-connect and both drag directions.
- [Window listeners leak or a drag remains stuck after unmount, Escape, or focus loss] → Remove `mousemove`/`mouseup`/`keydown` listeners in cleanup, cancel on Escape and window `blur`, and clear drag state on unmount.
- [Scroll offset or CSS scaling misaligns the pending wire] → Compute pointer canvas coordinates from `getBoundingClientRect()` plus scroll offsets, and derive port anchors from the same constants as committed wires.
- [A fast drop without an intervening `mousemove` over the target misses the port] → Resolve the target from the `mouseup` event target as well as the last hovered target.
- [Backspace deletes a wire while the user is editing a node parameter] → Guard the key handler against editable targets and do not prevent default in that case.
- [Wide wire hit areas block node interactions or canvas background clicks] → Keep hit paths below node cards in paint order, limit pointer events to the stroke, and stop propagation only for wire selection clicks.
- [Selected connection becomes stale after sidebar removal, node deletion, or reload] → Validate the selected id against the current project connections on every project update.
- [Drag interaction is mouse-only and not keyboard accessible] → Keep click-to-connect on focusable port buttons and expose an explicit toolbar remove button for deletion; no touch-specific behavior is promised.

## Migration Plan

No data or schema migration is required. The change adds UI interaction state and styles only; saved project JSON and connection records remain unchanged. Rollback is reverting the graph editor components, styles, and tests.
