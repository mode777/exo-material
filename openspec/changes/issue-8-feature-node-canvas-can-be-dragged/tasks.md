# Tasks

## 1. Viewport model and math

- [ ] 1.1 Add viewport constants and pure helpers to `plugin/src/components/graphLayout.ts` for min/max zoom (`0.25`–`4`), toolbar zoom step, clamped zoom, zoom-around-anchor, screen-to-graph conversion, screen drag delta to graph delta, and reset view, using the design's `{ x, y, zoom }` model; verify with new unit tests in `plugin/src/components/graphLayout.test.ts` covering clamping, anchor preservation, conversion, and reset.
- [ ] 1.2 Add local ephemeral viewport state/ref and a `.graph-world` layer in `GraphEditor.tsx` whose transform applies `{ x, y, zoom }` to the shared node-card and wire SVG subtree without calling `onChange`; verify existing `MaterialEditorApp` graph tests still pass and a new test confirms viewport transform changes do not alter session content or dirty state.

## 2. Bounded canvas layout

- [ ] 2.1 Update `plugin/src/styles.css` so `.graph-canvas` is a bounded, non-page-scrolling viewport (`position: relative`, `flex: 1`, `min-height: 0`, `overflow: hidden`) with a transformed `.graph-world` layer and non-clipping wire SVG, while keeping the toolbar, header, and sidebar outside the transformed content and preserving `--exo-*` theme tokens; verify via `npm run build --workspace plugin` and a source check of the responsive narrow-width canvas height rule.
- [ ] 2.2 Add a component/style assertion or layout test in `plugin/src/components/MaterialEditorApp.test.tsx` confirming node cards and wires are rendered inside the transformed world layer while the toolbar remains outside it; verify the test passes with `npm test --workspace plugin -- MaterialEditorApp.test.tsx`.

## 3. Toolbar controls and tool modes

- [ ] 3.1 Add explicit toolbar controls in `GraphEditor.tsx` for Pan tool, Zoom tool, Zoom in, Zoom out, and Reset view with accessible names, `aria-pressed` tool state, disabled zoom buttons at the 25% and 400% limits, and mutually exclusive Pan/Zoom mode toggles that return to the default edit mode when toggled off; verify with component tests in `MaterialEditorApp.test.tsx` checking names, pressed state, disabled states, and reset behavior.
- [ ] 3.2 Implement Zoom tool canvas clicks (primary click zooms in one step around the click point, Shift + primary click zooms out) and toolbar Zoom in/out stepping around the viewport center using the shared helpers; verify with component tests that assert transform updates and clamping at both limits.

## 4. Pan and zoom gestures

- [ ] 4.1 Implement pan gestures in `GraphEditor.tsx` via a capture-phase canvas mouse-down handler for the Pan tool, middle mouse button, and Space + primary drag, with window move/up cleanup and Space tracking that ignores editable controls, buttons, and contenteditable targets and clears on blur; verify tests cover each pan path, Space ignored while a node input is focused, and no project/dirty changes.
- [ ] 4.2 Add a non-passive wheel listener on the canvas viewport that prevents default, normalizes wheel deltas, and zooms around the pointer using a mocked canvas rect; verify tests assert anchored zoom, wheel default prevention, and 25%–400% limits.
- [ ] 4.3 Ensure pan gestures started over a node or port do not select the node, move node coordinates, start a connection, or trigger node controls, while middle-button and Space pan still work when a tool other than Pan is active; verify with tests covering pan over a node header and port.
- [ ] 4.4 Update node dragging in `GraphEditor.tsx` to convert pointer deltas through the current viewport zoom from a ref so nodes follow the pointer and final stored coordinates are correct at non-default pan/zoom; verify with tests dragging a node at a zoomed viewport and checking the stored project coordinates.

## 5. Integration verification

- [ ] 5.1 Run `bash scripts/factory/checks.sh` and confirm tests, lint, typecheck, and build all pass with existing selection, port, parameter, picker, preview, and export behavior preserved; verify no project schema, manifest, SDK, session, or non-`plugin/src` application files are changed by the feature.

## Workflow follow-up

- Archive the change after review and checks pass.
