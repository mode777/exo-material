# Tasks

## 1. Remove the ready editor header

- [ ] 1.1 Remove the `<header className="app-header">` block (title, file path, and Saved/Unsaved changes pill) from the ready `MaterialEditor` return in `plugin/src/components/MaterialEditorApp.tsx`, keeping the boot/error view heading and `state.path` passed to `ExportPanel` unchanged. Verify with a targeted test run or inspect the rendered ready view to confirm no application header, "Exo Material" heading, file path, or status pill renders.
- [ ] 1.2 Remove unused header/status CSS from `plugin/src/styles.css` (`app-header`, `file-path`, `status-dirty`, `status-saved` rules and `.app-header h1` selector references) and verify no remaining references to those class names exist in `plugin/`.

## 2. Update editor tests

- [ ] 2.1 Update `plugin/src/components/MaterialEditorApp.test.tsx` to remove the `Saved` text assertion and add ready-view assertions that no `header.app-header`, "Exo Material" heading, displayed project file path, or "Saved"/"Unsaved changes" pill renders, while keeping dirty-state assertions before and after save.
- [ ] 2.2 Add a boot/error view test in `plugin/src/components/MaterialEditorApp.test.tsx` confirming the "Exo Material" heading and error alert still render when no session or a boot error is supplied, and verify the targeted Vitest file passes.

## 3. Verification

- [ ] 3.1 Run `bash scripts/factory/checks.sh` and verify all deterministic checks (`npm test`, `npm run lint`, `npm run typecheck`, `npm run build`) pass with no manifest or SDK changes.

## Workflow follow-up

- Archive the change after the project's review requirements are satisfied.
- Verify the archived result.
