# Proposal

## Why

Adding a node currently requires opening one long dropdown containing every node type and then pressing a separate **Add node** button, which is slow and hard to scan. Grouping node choices by category in the graph toolbar (ribbon) makes adding a node a direct category-then-node choice.

## What Changes

- Replace the graph toolbar's existing **Add node** select and separate **Add node** button with one add menu button per `NodeCategory`, labeled with readable category names (Generator, Input, Filter, Blend, Ramp, Math, Channel, Output).
- Activating a category button opens a popover listing the node labels in that category; selecting a node adds it through the existing `addNode` behavior (default parameters and automatic placement) and records a normal graph edit.
- Keep only one category menu open at a time; selecting an item, pressing Escape, or clicking outside closes the open menu, and Escape returns focus to the triggering button.
- Keep controls keyboard-accessible with accessible names and expanded state, and style the new controls with the existing `--exo-*` theme tokens.
- Leave the existing connection hint and **Cancel connection** controls, node schema, catalog definitions, manifest permissions, rendering, and export behavior unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `material-editor`: Replace the single add-node dropdown-and-button flow with per-category add menus in the graph toolbar while preserving existing node creation behavior.

## Impact

Affected code is limited to the graph toolbar UI in `plugin/src/components/GraphEditor.tsx`, related theme styling in `plugin/src/styles.css`, and graph editor tests in `plugin/src/components/MaterialEditorApp.test.tsx`. No changes to `sdk/`, the plugin manifest or permissions, material project schema, node catalog definitions, rendering, or export behavior.
