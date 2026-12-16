# Design

## Context

Material Input nodes store a workspace folder path in their existing `folder` parameter (`plugin/src/graph/catalog.ts`). Preview and export resolution already join that folder with `metadata.json` and resolve `selection.maps` through `plugin/src/webgpu/workspaceSources.ts` (`parseMaterialMetadataText`, `resolveMaterialOutput`). The node card currently renders only a plain text input for `folder`.

The vendored SDK 1.12.0 exposes `editor.requestFiles({ multiple?: boolean, directory?: string })`, which uses the shell's native workspace file picker and resolves to `/`-rooted paths or `[]` on cancel (`sdk/src/client.ts`). It is gated by the shell's `filePicker` and `requestFiles` capabilities and the manifest's existing `workspace:read` permission, so no manifest or permission change is needed. See `proposal.md` for motivation and the delta spec for required behavior.

## Goals / Non-Goals

**Goals:**

- Add a **Pick material…** action on Material Input nodes that writes the containing workspace folder of a selected `metadata.json` into the existing `folder` parameter.
- Reuse the existing metadata validation so the picker and preview/export agree on what constitutes usable material metadata.
- Keep manual entry, cancellation, unsupported-shell handling, and validation failures non-destructive.
- Keep all workspace access through `MaterialEditorSession` and the SDK, with no new dependency, permission, or protocol code.

**Non-Goals:**

- Custom directory browsing, folder listings, or `workspace:list`.
- Picker support for Image Input or other node types.
- Checking that every map image referenced by `metadata.json` exists at selection time; preview/export validation continues to own map file readability.
- Changing project schema v1, node ids, parameter names, export layout, or manifest permissions.

## Decisions

### Use the SDK file picker with single selection

Call `editor.requestFiles({ multiple: false })` through `MaterialEditorSession` rather than building a directory browser. This uses the existing `workspace:read` permission and needs no manifest update. The optional `directory` start hint is omitted so a stale or empty current folder cannot affect whether the picker opens; any selection is explicitly validated before use. Alternatives considered: `listDirectory` (requires adding `workspace:list`, which was not approved) and a dropdown of discovered folders (needs directory listing and does not match picking an arbitrary `metadata.json`).

### Centralize selection validation in a small picker module

Add `plugin/src/materialPicker.ts` with small functions for the picker flow and its errors:

- A path rule that requires a `/`-rooted path whose basename is exactly `metadata.json` and derives the containing workspace folder by removing that final segment.
- A `pickMaterialFolder` flow that accepts the picker callback and a text reader, returns a discriminated result (`selected` with folder, `cancelled`, or `error` with message), and performs validation in order: picker result, filename, file read, then `parseMaterialMetadataText` from `workspaceSources.ts`.
- User-facing error mapping that turns missing picker support, permission denial, an already-pending picker, disposal, read failures, and metadata validation errors into actionable messages that mention manual folder entry where relevant.

Keeping these functions separate from React makes the path and validation rules directly unit-testable. `MaterialEditorSession` exposes `pickMaterialFolder()` by delegating to this module with its bridge's optional `requestFiles` method and existing `readTextFile`. `SessionBridge` gains optional `requestFiles?(options?: { multiple?: boolean }): Promise<string[]>`, which the real SDK editor satisfies and existing test bridges can implement when exercising the picker. No SDK types or protocol messages are reimplemented.

The selected metadata is validated with `parseMaterialMetadataText` only (valid JSON object with usable `selection.maps` entries). File namings for each map are not read here; existing preview/export source resolution remains the authority for map availability.

### Keep node update and error presentation in the graph layer

`MaterialEditorApp` passes a picker callback backed by `session.pickMaterialFolder()` into `GraphEditor`. `GraphEditor` tracks which node has a picker request in flight, disables that node's button while pending to prevent duplicate requests, and on a successful selection applies `updateNodeParams` to the node's `folder` parameter through the normal `onChange` path. That preserves dirty tracking, serialization, and schema v1 automatically. On cancellation it leaves project state untouched; on error it shows the message in the existing graph alert area (`role="alert"`).

`NodeCard` renders the **Pick material…** button beside the existing **Material folder** text input only for the `material` node's `folder` parameter. The text input remains present and editable in all states. The button is a normal `type="button"` control and uses existing theme-styled button/input classes; any minor layout adjustment to `.node-param` must use existing `--exo-*` theme conventions.

If the node is deleted while a picker request is pending, the resolved selection is ignored rather than recreating or editing a missing node.

## Risks / Trade-offs

- [Older Exo shells lack the native file picker or deny `workspace:read`] → SDK preflights these cases; the session maps the rejection to an actionable error, leaves the folder unchanged, and manual entry stays usable.
- [User selects a JSON file other than `metadata.json` or a broken `metadata.json`] → Validate filename, readable text, and metadata structure before updating; report the reason and preserve the current folder.
- [Picker request still pending when the user clicks again] → Disable the node's picker button while pending, and surface SDK `rate-limited` errors if a request still overlaps.
- [A file is renamed or deleted between selection and read] → The read fails, is reported as an actionable error, and no folder is stored.
- [Concurrent external project reload while the picker is open] → Apply the result only if the target node still exists in the latest project state; otherwise ignore it.
- [Path edge cases such as a `metadata.json` directly at workspace root] → Derive the folder by stripping only the final `/metadata.json` segment, preserving `/` for root; existing workspace path joining remains unchanged.

## Migration Plan

No migration is required. The feature is additive and only writes the existing string `folder` parameter through normal project edits. Manifest permissions, schema version, and existing projects remain compatible. Rollback is reverting the picker UI and session/helper additions without touching project files.
