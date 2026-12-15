# Module: Exo plugin integration
Purpose: Own Exo shell integration, document lifecycle and permission boundaries | Code: `plugin/public/exo-manifest.json`, `plugin/src/controller.ts`, `plugin/src/editor.tsx`, `plugin/src/session.ts`

## Responsibilities
- Manifest declares identity `com.mode777.exomaterial`, `**/*.material.json` frame file editor, permissions `workspace:read`, `workspace:write`, `workspace:files`, `events:subscribe`, and `engines.exo >= 0.14.0`.
- Controller page registers the declared glob/entry/label and completes registration.
- Editor entry connects through the SDK, applies and follows shell theme (`theme.css`, `followTheme()`), mounts the React editor app, and handles boot errors.
- `MaterialEditorSession` owns project load, edit/dirty state, save requests/results, external file changes, shell errors and dispose; it uses SDK methods only (`readFile`, `onSaveRequest`, `onSaveResult`, `onFileChanged`, `setDirty`, `onDispose`, `onError`). It also exposes workspace text/binary reads and `workspace:files` mkdir/write helpers with `capabilities.workspaceFiles` checks.

## Interface
- Controller: `connectBrowserPlugin()` in register mode → `registration.register({ glob: '**/*.material.json', entry: 'editor.html', label: 'Material' })` → `complete()`.
- Editor session: load UTF-8 file content → display/edit raw JSON → save requests return `{ text }`; save results update version/dirty; external changes reload only when clean and preserve dirty buffers with a notice; shell errors surface as messages; dispose detaches listeners and stops theme following.

## Relevant details (optional)
- All shell communication uses the vendored `@exo/plugin-sdk`; manifest fields stay exact and all pages stay within the plugin root.
- Never read or write `exo.json` or `/.exo/**`; external changes never silently replace a dirty buffer.
- Live theme changes require `events:subscribe`; without it `followTheme()` only applies the initial theme.
- `workspace:files` and `engines.exo >= 0.14.0` are declared for export writes; workspace operations fail with an actionable error if the shell lacks `workspaceFiles` capability.

## Dependencies (optional)
- Uses: `@exo/plugin-sdk`, Editor UI, Node graph (later), Exporter (later)
- Used by: Editor UI

## Decisions (optional)
| Date | Decision | Why | Alternatives | Status |
|---|---|---|---|---|
| 2026-12-15 | Visible frame file editor for `*.material.json` | Editor needs a full node graph and preview UI in the document area | Hidden transform handler, standalone site | active |
| 2026-12-15 | Add `events:subscribe` permission in stage 01 | Required for live shell theme updates via `followTheme()` (user approved) | Initial theme only | active |
| 2026-12-15 | Temporary raw-JSON textarea placeholder | Keeps stage 01 shell lifecycle verifiable before the node graph exists | Building graph UI in stage 01 | active |
