# Design

## Context

See `proposal.md` — Why, and `specs/material-editor/spec.md` for behavior.

The native panel is already declared in `plugin/public/exo-manifest.json` as
`material-sidebar` and registered by `plugin/src/controller.ts`; the panel frame
and its live editor synchronization already exist in `plugin/src/panel.tsx` and
`plugin/src/panelBridge.ts`. Issue #5 intentionally did not call
`requestPanel`, assuming Exo's native panel controls were sufficient, so the
editor frame never asks the shell to show its panel and the shell can display a
panel belonging to another plugin.

Vendored SDK 1.12.0 already provides the needed protocol surface on
`EditorClient`/`FrameClient`:

- `requestPanel(panel, action)` behind `capabilities.requestPanel`, resolving to
  `{ panel, open }` and rejecting with an `ExoProtocolError` when unsupported or
  failed.
- `initialization.plugin.id`, `instanceId`, `capabilities.editorContext`,
  `subscribe('editor/active')`, and `onEvent('editor/active', ...)` for
  detecting when this editor instance becomes the active tab.

`EditorPanelClient` in `plugin/src/panelBridge.ts` currently exposes only local
event methods and local-event/editor-context capability flags; it does not
expose panel requests or active-editor events. No SDK, manifest, permission, or
schema change is needed.

## Goals / Non-Goals

**Goals:**

- Ask the shell to show `material-sidebar` when a material editor is opened and
  when an already-open material editor tab becomes active again.
- Filter `editor/active` notifications to this plugin and editor instance and
  coalesce duplicate in-flight requests.
- Preserve native Exo panel controls as authoritative: no plugin toggle, no
  auto-hide on focus loss, and manual hiding stays hidden until the next open or
  tab activation.
- Keep the editor usable when the shell lacks `requestPanel` support or a
  request fails.

**Non-Goals:**

- Changing the manifest panel contribution, controller registration, panel
  layout/content, or panel synchronization protocol.
- Hidden-panel preference persistence or custom show/hide UI.
- Auto-hiding the panel when switching to another surface or editor.
- Changing SDK code, permissions, project schema, rendering, or export.

## Decisions

### Extend the editor panel client contract with optional capabilities

Add optional members to `EditorPanelClient` for `requestPanel`,
`capabilities.requestPanel`, `initialization.plugin.id`, and
`subscribe`/`onEvent` for `editor/active` (plus optional `unsubscribe` for
cleanup). Keeping them optional preserves existing test fakes and older-shell
paths while matching the real `EditorClient` structurally. Export a shared
`MATERIAL_PANEL_ID = 'material-sidebar'` constant from `panelBridge.ts` so the
auto-show request cannot drift from the declared/registered panel id.

Alternative considered: adding a separate narrow adapter solely for panel
requests. Rejected because `EditorPanelClient` already abstracts the editor SDK
for this bridge and tests.

### Use an editor auto-show hook driven by open/ready and active transitions

Add `useEditorPanelAutoShow` alongside `useEditorPanelSync` in
`plugin/src/panelBridge.ts`, taking the editor client, the active editor's path
context as needed, and an `enabled` flag matching the sync hook (session exists
and is not `loading`/`disposed`). Behavior:

1. **Initial reveal:** when `enabled` becomes true for an editor instance, call
   `requestPanel(MATERIAL_PANEL_ID, 'show')` once. Waiting until the session
   leaves `loading` avoids opening the panel before the first material snapshot
   is available.
2. **Tab reactivation:** when `capabilities.editorContext` is supported, subscribe
   to `editor/active` and track whether this editor instance is currently known
   active. A notification with `active: true` for this plugin id and
   `instanceId` requests show. Notifications for other plugins/instances or
   `active: false` mark this instance inactive without requesting show; a later
   `active: true` transition for this instance requests show again. Repeated
   active notifications while already marked active do not re-show a manually
   hidden panel.
3. **No auto-hide:** active/false events and unmount/disposal never call
   `requestPanel(..., 'hide')`. Cleanup detaches the listener and unsubscribes
   without changing panel visibility.
4. **Coalescing:** if a show request is already in flight, additional triggers
   share/reuse it rather than issuing parallel requests. Once settled, a later
   activation can issue a new request.

Alternative considered: calling `requestPanel` from `editor.tsx` during boot.
Rejected because active-tab changes happen while the frame stays mounted, and
the hook needs access to editor lifecycle/capability state and testability
through the existing panel bridge layer.

### Degrade by capability and surface only non-blocking failures

Before requesting, check `capabilities.requestPanel === true` and that
`requestPanel` is callable. If not, skip auto-show silently: do not show an
error and do not interfere with graph editing, while the panel remains
available through native controls. If the method is present but the request
rejects, catch the rejection and expose an actionable, non-blocking message
from the hook (for example, "Could not open the Material panel automatically:
…. You can open it from Exo's panel controls."). A later successful request
clears that message. Subscription failures catch the same way and do not block
the editor; initial reveal still works without active-tab tracking.

`MaterialEditorApp` renders the hook's message inline alongside existing status
messages and never hides or unmounts the graph editor because of it.

Alternative considered: relying on the SDK rejection for unsupported shells.
Rejected because the clarified behavior requires no error/console noise when
the shell simply lacks panel-request support.

### Keep tests at the bridge and editor app layers

Extend `plugin/src/panelBridge.test.tsx` with fake editor clients implementing
the new optional members to cover initial show, active-event matching/filtering,
re-activation after focus changes, repeated-active suppression, in-flight
coalescing, missing capability, rejection messaging, subscription cleanup, and
never calling hide. Extend `MaterialEditorApp.test.tsx` to verify the editor
renders normally and requests `material-sidebar` after ready, reactivates on
matching events, and shows the non-blocking message on failure while the graph
remains usable. Update the local shell verification instructions in `README.md`.

## Risks / Trade-offs

- [Inactive editor frames may mount during workspace restore and trigger the
  initial reveal] → Treat frame mount with a ready session as the open trigger
  required by the issue; restrict subsequent reveals to active-instance
  transitions, coalesce requests, and never hide other panels.
- [Repeated or racing `editor/active` events re-open a manually hidden panel] →
  Track active state per instance, only request on active transition, and
  coalesce in-flight requests.
- [Older shells lack `requestPanel` or `editorContext`] → Skip unavailable
  behavior without blocking, keep native panel controls working, and surface
  only actionable non-blocking messages for actual request/subscription failures.
- [Request failures create alert noise while editing] → Keep the message inline,
  non-blocking, and clear it after a later successful reveal; the graph editor
  remains fully interactive.

## Migration Plan

No data, schema, manifest, or permission migration is required. Rollback is
removing the auto-show hook and its editor wiring/tests; the panel declaration,
registration, and manual native-control workflow remain unchanged in either
direction.
