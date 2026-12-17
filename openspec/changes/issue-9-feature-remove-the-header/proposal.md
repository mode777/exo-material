# Proposal

## Why

The ready editor view currently renders a top header with the "Exo Material" title, the open file's path, and a Saved/Unsaved changes pill. That strip consumes vertical space while duplicating information the Exo shell already provides: the tab identifies the file and shows its dirty dot. Removing the header gives the graph editor and sidebar more usable height.

## What Changes

- Remove the entire `<header className="app-header">` from the ready `MaterialEditor` view in `plugin/src/components/MaterialEditorApp.tsx`, including the "Exo Material" title, the file-path display, and the Saved/Unsaved changes status pill.
- Keep the boot/error view's `<h1>Exo Material</h1>` and the document `<title>` unchanged.
- Remove CSS rules that become unused (`app-header`, `file-path`, `status-dirty`, `status-saved`) and unused header-specific selector references from `plugin/src/styles.css`.
- Update component tests that assert on the removed header text or the "Saved" pill, and add coverage that the ready editor renders no application header, title, file path, or status pill while still preserving dirty-state tracking and passing the project path to export.
- Do not relocate the dirty/saved status indicator; the Exo tab's dirty dot remains the indicator.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `material-editor`: The ready editor view no longer renders an in-page application header, title, file path, or Saved/Unsaved changes status pill, leaving file identity and dirty indication to the Exo shell tab.

## Impact

Affected code is limited to `plugin/src/components/MaterialEditorApp.tsx`, the unused header/status CSS in `plugin/src/styles.css`, and `plugin/src/components/MaterialEditorApp.test.tsx`. No changes to `sdk/`, the plugin manifest or permissions, session or dirty-state protocol, project schema, export behavior, rendering, or the boot/error view.
