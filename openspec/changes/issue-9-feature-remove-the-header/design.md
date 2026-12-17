# Design

## Context

See `proposal.md` for motivation. The ready editor view is rendered by `MaterialEditor` in `plugin/src/components/MaterialEditorApp.tsx`. Its only header is a `<header className="app-header">` containing an `<h1>Exo Material</h1>`, a `<p className="file-path">` showing `state.path`, and a `<span className="status-dirty|status-saved">` pill. The boot/error view in `MaterialEditorApp` separately renders `<h1>Exo Material</h1>`.

`state.path` is also passed to `ExportPanel` (`projectPath`), and dirty state is tracked by `MaterialEditorSession` and reported to Exo through the shell save/dirty mechanism. The Exo tab already displays a dirty dot.

## Goals / Non-Goals

**Goals:**

- Remove the in-page header from the ready editor view, including title, file path, and status pill.
- Leave boot/error view, session behavior, export path handling, and layout structure intact; the existing flex/grid layout naturally gives the freed space to `.editor-layout`.
- Keep tests meaningful by replacing removed header assertions with absence checks plus existing state/save assertions.

**Non-Goals:**

- Relocating the dirty/saved status pill into another panel.
- Changing the document `<title>`, Exo tab behavior, or session/dirty protocol.
- Redesigning `.app`, `.editor-layout`, graph, or sidebar spacing beyond removing the header.
- Changing export behavior or `ExportPanel` props.

## Decisions

### Delete the header markup rather than hiding it with CSS

Remove the `<header className="app-header">` element entirely from `MaterialEditor`. Deleting the markup instead of applying `display: none` keeps the removed title, path, and status text out of the DOM and accessibility tree, and removes dead elements and state reads from the header. `state.path` and `state.dirty` remain used elsewhere or by session behavior, so no state plumbing changes are needed.

### Remove now-unused CSS rules

Delete the `.app-header`, `.file-path`, `.status-dirty`, and `.status-saved` rule blocks from `plugin/src/styles.css`, and remove `.app-header h1` from the grouped heading selectors. Keep `.app`, `.app-boot`, and `.editor-layout` rules unchanged; no replacement spacing or layout rules are needed because the header was a flex child and the remaining `.editor-layout` already uses `flex: 1; min-height: 0`.

### Do not relocate the status pill

The Exo tab's dirty dot is the intended dirty indicator (confirmed in issue clarification). Removing the pill entirely avoids adding redundant UI inside panels. Dirty state continues to be tracked and reported through `MaterialEditorSession`.

### Update tests without weakening coverage

In `plugin/src/components/MaterialEditorApp.test.tsx`, replace the `screen.findByText('Saved')` assertion with checks that the ready editor has no `header.app-header`, no "Exo Material" heading, no displayed `/materials/rock.material.json` path, and no "Saved"/"Unsaved changes" pill, while retaining the existing `session.getState().dirty` assertions before and after save. Add a boot/error view assertion that the "Exo Material" heading and alert still render when no session is provided.

## Risks / Trade-offs

- [Users can no longer see the open file path in the editor] → The Exo shell tab already identifies the open file, and `ExportPanel` continues to use the path for export targeting.
- [Removing `.app-header h1` grouping might affect other heading styles] → Only the `.app-header h1` selectors are removed; boot view heading keeps default styling, and other panel heading selectors remain untouched.
- [Stale CSS classes left behind] → Verify no remaining references to `app-header`, `file-path`, `status-dirty`, or `status-saved` in `plugin/`.

## Migration Plan

No migration is required. This is a UI-only removal with no schema, session, manifest, or export changes. Rollback is restoring the header markup, CSS rules, and test assertions.
