# Tasks

## 1. Material picker core

- [x] 1.1 Add `plugin/src/materialPicker.ts` with folder derivation from a `/`-rooted `metadata.json` path, selection validation using `parseMaterialMetadataText`, `selected`/`cancelled`/`error` results, and actionable picker error messages. Verify with new unit tests covering valid paths, non-`metadata.json` files, unreadable metadata, invalid JSON/missing usable maps, cancellation, missing picker support, and SDK-style picker errors.
- [x] 1.2 Add `plugin/src/materialPicker.test.ts` (or equivalent colocated test) and run the targeted Vitest file to confirm all picker validation and error-message cases pass without reading map image files.

## 2. Session picker bridge

- [x] 2.1 Extend `SessionBridge` in `plugin/src/session.ts` with optional `requestFiles?(options?: { multiple?: boolean }): Promise<string[]>` and add `MaterialEditorSession.pickMaterialFolder()` that delegates to the picker module with `{ multiple: false }`, its existing `readTextFile`, and bridge picker forwarding. Verify with `plugin/src/editor.test.ts` tests covering successful forwarding, cancellation, unavailable bridge method, and error preservation of the current session state.
- [x] 2.2 Confirm `plugin/src/editor.tsx` needs no permission or manifest changes (SDK editor already supplies `requestFiles`) and run `npm test --workspace plugin -- --run src/editor.test.ts` (or the repository's equivalent Vitest invocation) to verify session tests pass.

## 3. Material Input node UI and graph wiring

- [x] 3.1 Update `plugin/src/components/NodeCard.tsx` to render a **Pick material…** button next to the existing **Material folder** text input for the Material Input node's `folder` parameter, accept picker/pending props, and keep manual entry editable at all times. Verify with component/editor tests that the button and text field render together and manual folder edits still update the node parameter.
- [x] 3.2 Update `plugin/src/components/GraphEditor.tsx` and `plugin/src/components/MaterialEditorApp.tsx` to pass the session-backed picker callback, prevent duplicate in-flight requests by disabling the picker while pending, ignore results for deleted nodes, apply successful folders through the normal `updateNodeParams`/`onChange` path, and show picker errors in the existing `role="alert"` message area. Verify with new `MaterialEditorApp.test.tsx` cases for selecting `/PolyHaven/rock_face_03/metadata.json` (folder updated, project dirty, schema v1 preserved), cancel (no change), non-metadata/invalid metadata errors, picker denial/unavailable error with manual entry usable, and one request while pending.
- [x] 3.3 Update `plugin/src/components/MaterialEditorApp.test.tsx`'s test bridge to support `requestFiles` and path-specific metadata reads, then run the targeted component test file to confirm all new picker scenarios pass without regressing existing editor tests.

## 4. Verification

- [x] 4.1 Run `bash scripts/factory/checks.sh` and verify all deterministic checks (`npm test`, `npm run lint`, `npm run typecheck`, `npm run build`) pass with no manifest or SDK changes.

## Workflow follow-up

- Archive the change after the project's review requirements are satisfied.
- Verify the archived result.
