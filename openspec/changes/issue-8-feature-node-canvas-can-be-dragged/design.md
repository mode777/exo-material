# Design

See `proposal.md` for motivation and `specs/material-editor/spec.md` for required behavior.

## Context

The graph is rendered by `plugin/src/components/GraphEditor.tsx` as an absolutely positioned SVG wire layer plus absolutely positioned `NodeCard` elements inside `.graph-canvas`. Node coordinates live in the project (`node.x`, `node.y`) and are passed unchanged to card `left`/`top`; wires are computed in the same graph coordinates. `.graph-canvas` currently uses `overflow: auto` with a fixed `1800×1200` SVG, so scrolling moves the whole page region and is coupled to the editor layout. `.app` is a full-height flex column, `.editor-layout` is a two-column grid, and `.graph-editor` contains the toolbar above the canvas. On narrow widths the layout collapses to one column and the canvas gets a minimum height.

Existing graph editing interactions use mouse events directly: `NodeCard` starts node dragging on the header, the canvas clears selection on background click, and ports/inputs/buttons handle their own events. The project schema, dirty tracking, serialization, and tests must remain unchanged.

## Goals / Non-Goals

**Goals:**

- Introduce one shared viewport transform (`x`, `y`, `zoom`) applied to a single graph world layer containing both node cards and wires, so they always move and scale together.
- Make `.graph-canvas` a bounded, non-page-scrolling viewport that fills the available graph panel area.
- Support Pan tool, middle-mouse drag, Space + primary drag, mouse-wheel zoom toward the pointer, Zoom tool, Zoom in/out, and Reset view.
- Keep pan/zoom ephemeral and local to `GraphEditor`; convert node-drag deltas into graph coordinates so project coordinates stay correct at any zoom.
- Preserve existing selection, port, parameter, picker, and node-drag behavior when no pan gesture is active.
- Keep layout constants and transform math isolated and unit-testable.

**Non-Goals:**

- Persisting viewport position/zoom in `.material.json` or session state.
- Fit-to-content layout, minimap, overview, or animated viewport transitions.
- Native scrollbars, scroll-wheel panning (plain wheel zooms), or CSS `scroll` containers for graph content.
- Touch gestures, trackpad pinch-zoom, or new keyboard shortcuts beyond Space as a pan modifier.
- Changing the node schema, coordinates model, wire geometry, manifest, SDK, previews, or export.

## Decisions

### Single transformed graph world layer

Render a `.graph-world` element inside `.graph-canvas` with `position: absolute; top: 0; left: 0; transform-origin: 0 0; transform: translate(<x>px, <y>px) scale(<zoom>)`. Both the wire SVG and node cards remain children of this layer with graph coordinates unchanged. The SVG uses `overflow: visible` so wires extending beyond the node bounds are not clipped, while the outer viewport uses `overflow: hidden`.

Screen-to-graph mapping is `graph = (screen - offset) / zoom`, and graph-to-screen is `screen = graph * zoom + offset`. The viewport lives in `GraphEditor` React state plus a ref for event handlers that must read the latest value without re-subscribing. This delivers a shared transform with minimal changes to `NodeCard` and wire building.

Alternative considered: applying zoom/pan separately to each node and to wire paths. Rejected because two coordinate systems would drift and require touching wire geometry and every node position calculation.

### Viewport math helpers in `graphLayout.ts`

Keep `NODE_WIDTH` and other layout constants where they are, and add pure viewport helpers/constants to `plugin/src/components/graphLayout.ts` (or a small adjacent helper module re-exported there) for:

- `MIN_ZOOM = 0.25`, `MAX_ZOOM = 4`, a fixed toolbar zoom step (e.g. `1.25`), and a wheel-to-zoom factor function.
- Clamping zoom to the limits.
- Zooming around an anchor point in canvas screen coordinates by adjusting `x`/`y` so the graph point under the pointer stays fixed.
- Converting a screen-space drag delta to graph-space coordinates by dividing by `zoom`.
- Resetting to `{ x: 0, y: 0, zoom: 1 }`.

Helper functions are unit-testable without DOM layout, avoiding fragile jsdom rectangle assumptions for the math while component tests mock `getBoundingClientRect` for pointer anchoring.

### Canvas sizing and responsive layout

Make `.graph-canvas` a `position: relative`, `flex: 1`, `min-height: 0`, `overflow: hidden` viewport inside the existing `.graph-editor` column, so it fills whatever space the editor grid gives it without growing with graph content and without scrolling the page. Ensure ancestors keep `min-height: 0` so the canvas can shrink inside the full-height `.app` flex layout. At the `max-width: 860px` breakpoint, keep the single-column layout and give the canvas a bounded height (e.g. a rule-based height/min-height with `overflow: hidden`) rather than content-driven height. The toolbar stays above the viewport; header and sidebar stay outside it.

Alternative considered: keep `overflow: auto` and translate scroll positions. Rejected because scrollbars and extent management fight zooming, cannot easily anchor wheel zoom to the pointer, and still couple content size to element dimensions.

### Toolbar controls and tool state

Extend `.graph-toolbar` with a clearly separated canvas-control group:

- **Pan tool** toggle button (`aria-pressed`) switching tool state to `pan`; activating it again returns to the default edit tool.
- **Zoom tool** toggle button (`aria-pressed`) switching tool state to `zoom`; activating it again returns to the default edit tool. While active, primary click on the canvas zooms in one step around the click point; Shift + primary click zooms out one step.
- **Zoom in** and **Zoom out** buttons stepping around the viewport center and disabling at `MAX_ZOOM`/`MIN_ZOOM`.
- **Reset view** button restoring `{ x: 0, y: 0, zoom: 1 }`.

Buttons are normal `type="button"` controls with descriptive accessible names and use existing `--exo-*` theme tokens/classes. Default tool state is an edit/select mode. Only one tool mode is active at a time.

### Gesture arbitration across nodes and canvas

Pan gestures must win before `NodeCard` handlers start node dragging or selection. Attach a capture-phase mouse-down handler on `.graph-canvas` that starts a pan and stops propagation when any of these holds:

- active tool is `pan` and the primary button is pressed;
- middle button is pressed (regardless of tool);
- Space is held and the primary button is pressed.

During pan, listen on `window` for mousemove/mouseup, update viewport offset, and clear listeners on mouseup/blur. Do not call `onChange` or `onSelectNode`. Right-click remains untouched. When the active tool is `zoom`, primary click on the canvas (and not on a toolbar/control) zooms around the pointer; editing events on form controls should not start zoom.

Track Space with window/canvas keyboard listeners: ignore events when the event target or active element is an input, textarea, select, button, or contenteditable element, ignore key repeat, prevent default page scrolling when the canvas has focus, and clear the held state on keyup and window blur. Canvas is focusable (`tabIndex={0}`) and receives focus on pointer down so Space panning has a clear scope.

Middle-button and Space pan gestures are handled in capture phase so they do not trigger node selection, port clicks, or connection changes on the node underneath.

Alternative considered: each `NodeCard` checking tool state. Rejected because it spreads viewport concerns into every interactive child and risks missing the unknown-node fallback card or future node UI.

### Wheel zoom and pointer anchoring

Attach a non-passive `wheel` listener (native `addEventListener` or equivalent React handling that reliably calls `preventDefault`) to the canvas viewport. Normalize wheel delta for delta modes, compute pointer position relative to the canvas bounding rect, and apply zoom-around-anchor using the shared helper, clamping to 25%–400%. Prevent default so the wheel never scrolls the page or editor while over the canvas.

### Node dragging at zoom

Update `handleStartDrag` to read the current viewport zoom from a ref and divide pointer deltas by `zoom` before computing the rendered drag position and final rounded graph coordinates. Node cards still render at project coordinates inside the transformed world layer. Wires are rebuilt from the same drag preview positions and therefore follow the node at any zoom. Panning or zooming alone never calls `onChange`.

### Ephemeral state and compatibility

Viewport state is local UI state only; it resets on remount/reload and is not serialized or included in dirty tracking. No project schema, session, component props from `MaterialEditorApp`, or storage changes are required beyond the existing `GraphEditor` usage. Existing node, connection, picker, and parameter behavior remains intact when the default edit tool is active.

## Risks / Trade-offs

- [jsdom has no real layout, so pointer anchoring and canvas rects can be zero in tests] → Mock `getBoundingClientRect` in component tests and keep transform math in pure helpers with direct unit tests.
- [React may attach wheel listeners passively in some setups, making `preventDefault` ineffective] → Attach the wheel handler with an explicit non-passive listener via ref/effect and test that default is prevented.
- [Space panning could interfere with typing or activating toolbar buttons] → Ignore Space when focus/target is an editable control or button, and clear modifier state on blur.
- [Middle-button or Space drag over a node might select or move it] → Handle pan initiation in capture phase and stop propagation before node handlers run.
- [Zoomed node drag might drift from the pointer] → Convert all drag deltas through `viewport.zoom`, using current values from a ref to avoid stale closures.
- [Pan tool blocking normal editing can confuse users] → Provide visible pressed/active state, keep the default tool for editing, and allow clicking the active tool to return to default mode.
- [Wire SVG clipping at large graph coordinates] → Set SVG `overflow: visible` inside the transformed world layer while the outer viewport clips to its bounds.
- [Wheel zoom at limits could invert or jump] → Clamp every zoom change and have unit tests cover min/max behavior and anchor preservation.

## Migration Plan

No migration is required. The feature changes only viewport presentation and interaction in the editor UI, keeps schema v1 and project files untouched, and can be rolled back by reverting the graph editor, layout helper, styles, and test changes.
