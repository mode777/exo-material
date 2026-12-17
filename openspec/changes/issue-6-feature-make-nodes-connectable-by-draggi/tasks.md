# Tasks

## 1. Drag-to-connect and pending wire

- [ ] 1.1 Add port drag tracking in `plugin/src/components/GraphEditor.tsx` and port data attributes/events in `plugin/src/components/NodeCard.tsx`: start tracking on primary-button port `mousedown`, activate after a small movement threshold, stop node/canvas interference, convert pointer positions to canvas coordinates including scroll, compute pending-wire anchors from existing layout constants, snap to hovered opposite-direction ports, and cancel on Escape, window blur, empty-canvas release, or unmount. Verify with new `MaterialEditorApp.test.tsx` cases covering output→input and input→output connections, pending wire movement/scroll coordinates, Escape and empty-canvas cancellation, and unchanged click-to-connect behavior.
- [ ] 1.2 Add forbidden-target evaluation and feedback in `GraphEditor.tsx` and `plugin/src/styles.css`: normalize opposite-direction ports to `from`/`to`, reuse `checkNewConnection` for preview and `addConnection` on release, treat same-direction ports as forbidden, show the blocked icon/not-allowed cursor state on invalid targets and a validation error in the existing `role="alert"` area on rejected drops, and leave the project unchanged on rejection. Verify with tests for port-kind mismatch, Map Output map-kind mismatch, duplicate connections, cycles, same-direction ports, valid release, and rejected-drop error display.
- [ ] 1.3 Ensure drag activation suppresses the follow-up port `click` while sub-threshold clicks still reach the existing click-to-connect handler, and that any previous click-pending state/message is cleared when a drag starts. Verify with tests that click-to-connect and drag-to-connect both work and do not interfere with each other.

## 2. Wire selection, highlighting, and deletion

- [ ] 2.1 Add selectable wire hit paths in the SVG layer of `GraphEditor.tsx` and selection styles in `plugin/src/styles.css`: make each wire clickable without making the whole SVG capture canvas background clicks, select and highlight the clicked wire distinctly from selected nodes, switch selection when another wire is clicked, clear selection on canvas background click, and clear stale selection when the connection no longer exists after sidebar removal, node deletion, or project reload. Verify with component tests asserting selection classes/highlight state, canvas click clearing, and stale-selection cleanup.
- [ ] 2.2 Add connection deletion in `GraphEditor.tsx`: a window `keydown` handler for Delete/Backspace that removes the selected connection via `removeConnection` only when focus is not in an input/select/textarea/content-editable element, and a toolbar control visible when a wire is selected that removes the selected connection. Clear selection after deletion, mark the project dirty through the normal `onChange` path, keep existing sidebar Remove buttons and labels unchanged, and add any new styles using `--exo-*` tokens. Verify with tests for Delete, Backspace, toolbar removal, ignored key presses while editing node parameters, no-op key presses with no selection, and unchanged sidebar removal behavior.

## 3. Integration verification

- [ ] 3.1 Run `bash scripts/factory/checks.sh` and confirm `npm test`, `npm run lint`, `npm run typecheck`, and `npm run build` pass with no changes to `sdk/`, the manifest, project schema, or export/rendering code.

## Workflow follow-up

- Archive the change after the project's review requirements are satisfied.
- Verify the archived result.
