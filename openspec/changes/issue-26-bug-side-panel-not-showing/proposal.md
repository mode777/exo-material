# Proposal

## Why

Opening or focusing a `*.material.json` material editor leaves Exo's side panel
unopened or showing another plugin's panel, even though the Material panel is
declared and registered. Issue #5 intentionally left visibility to Exo's native
panel controls without asking the shell to reveal the panel, so the material
editor's own panel is never surfaced when its tab opens.

## What Changes

- Make the material editor automatically ask the Exo shell to show the declared
  `material-sidebar` panel through the vendored SDK's existing `requestPanel`
  capability when a material project opens and whenever an already-open material
  editor tab becomes active again.
- Trigger the request only for the active material editor instance: match the
  plugin id and editor `instanceId` from `editor/active` events, ignore events
  for other surfaces or editor instances, and coalesce duplicate in-flight show
  requests.
- Keep Exo's native panel controls authoritative. Do not add a plugin-authored
  toggle, do not auto-hide the panel when focus leaves material editors, and do
  not immediately re-show the panel while the user remains in the same editor
  after manually hiding it.
- Degrade safely on shells without panel-request support: skip auto-show with no
  error blocking the editor and leave the Material panel usable through native
  controls. If an attempted show request fails, show an actionable, non-blocking
  message in the editor.
- Keep manifest permissions, the panel contribution and controller registration,
  the vendored SDK, project schema, preview rendering, and export behavior
  unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `material-editor`: Automatically reveal the native Material panel when a
  material editor opens or becomes active again, while preserving native Exo
  show/hide controls and safe fallback when panel requests are unavailable.

## Impact

Affected code is limited to the editor-side panel bridge types and an
auto-show hook in `plugin/src/panelBridge.ts`, editor wiring in
`plugin/src/components/MaterialEditorApp.tsx`, their tests, and local shell
verification notes in `README.md`. The manifest, controller panel registration,
panel page, SDK, permissions, schema, rendering, and export remain unchanged.
