# Module: Exo plugin integration
Purpose: Own Exo shell integration and permission boundaries | Code: `TBD`

## Responsibilities
- Manifest declaring the plugin identity, permissions and `*.material.json` file editor contribution.
- Controller page registers the file editor glob; editor page mounts the node editor in a frame.
- Bridge SDK lifecycle: read project via `editor.readFile`, save via `onSaveRequest`/`onSaveResult`, report dirty via `setDirty`, follow theme via `followTheme`, and access workspace files via `editor.*` file helpers.

## Interface
- Controller: connect in register mode, register declared glob/entry/label, complete registration; errors surface as boot errors.
- Editor: connect in editor mode, expose file content/save/change/dispose/error/theme/workspace-file capabilities to the UI; errors surface without retry on protocol mismatch.

## Relevant details (optional)
- All shell communication uses the vendored `@exo/plugin-sdk`; manifest fields must be exact and all pages stay within the plugin root.
- Never read or write `exo.json` or `/.exo/**`; external file changes never silently replace a dirty buffer.
- `workspace:files` is required for exports and requires `engines.exo >= 0.14.0`.

## Dependencies (optional)
- Uses: `@exo/plugin-sdk`, Editor UI, Node graph, Exporter
- Used by: Editor UI

## Decisions (optional)
| Date | Decision | Why | Alternatives | Status |
|---|---|---|---|---|
| 2026-12-15 | Visible frame file editor for `*.material.json` | Editor needs a full node graph and preview UI in the document area | Hidden transform handler, standalone site | active |
