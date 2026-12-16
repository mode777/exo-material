# Proposal

## Why

Adding a Material Input node currently requires typing its material folder path by hand, even though the desired material is already in the workspace as a `metadata.json` file. A workspace file picker removes that error-prone path entry while keeping the existing folder-based node model.

## What Changes

- Add a **Pick material…** action beside the Material Input node's existing **Material folder** text field.
- Use the Exo SDK's native workspace file picker (`requestFiles`, single selection) to choose a `metadata.json`; no manifest permission change is required.
- Derive the containing workspace folder from the selected `metadata.json` path and write it to the existing `folder` parameter after validating that the selected file is `metadata.json` and its metadata is readable and valid.
- Keep the manual folder field available, leave the current folder unchanged on cancel or error, and surface actionable errors when a selection is rejected or the picker is unavailable.
- Keep the material project schema v1, preview/export resolution, and all other node types unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `material-editor`: Add workspace material-picker behavior for the Material Input node while preserving the existing folder parameter and manual entry.

## Impact

Affected code is limited to the editor UI wiring for Material Input nodes, session/bridge access to the SDK file picker, and a helper that validates the selected `metadata.json` and derives its folder. No changes to `sdk/`, the plugin manifest or permissions, project schema, rendering, or export output.
