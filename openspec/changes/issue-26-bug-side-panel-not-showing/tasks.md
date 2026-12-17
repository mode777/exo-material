# Tasks

## 1. Editor auto-show contract and hook

- [x] 1.1 Extend the optional `EditorPanelClient` contract in
  `plugin/src/panelBridge.ts` with `requestPanel`, `capabilities.requestPanel`,
  `initialization.plugin.id`, and `editor/active` subscription/event methods,
  export the shared `material-sidebar` panel id constant, and implement a
  `useEditorPanelAutoShow` hook with initial reveal after ready, active-instance
  transition filtering, in-flight coalescing, no hide requests, capability
  skip, and non-blocking actionable failure messaging; verify
  `npm run typecheck --workspace plugin` and `npm run lint --workspace plugin`
  pass.
- [x] 1.2 Add bridge hook tests in `plugin/src/panelBridge.test.tsx` with fake
  editor clients covering initial show, matching/ignored `editor/active`
  events, re-activation after away/back, repeated-active suppression, in-flight
  coalescing, missing `requestPanel` capability, request/subscribe rejection
  messages, cleanup, and no `hide` calls; verify
  `npm test --workspace plugin -- src/panelBridge.test.tsx` passes.

## 2. Material editor integration

- [x] 2.1 Wire `useEditorPanelAutoShow` into
  `plugin/src/components/MaterialEditorApp.tsx` using the same ready/enabled
  condition as panel synchronization, render its non-blocking message inline
  without affecting the graph view, and keep manual native panel controls
  untouched; verify `npm run typecheck --workspace plugin` passes.
- [x] 2.2 Extend `plugin/src/components/MaterialEditorApp.test.tsx` to verify
  the editor requests `material-sidebar` show after opening, requests show again
  on a matching active-tab event, renders no error when panel requests are
  unsupported, and shows the actionable non-blocking message while keeping the
  graph usable when a request rejects; verify
  `npm test --workspace plugin -- src/components/MaterialEditorApp.test.tsx`
  passes.

## 3. Documentation and verification

- [x] 3.1 Update the local Exo shell verification steps in `README.md` to
  describe the Material panel auto-showing when a material opens or its tab
  becomes active again, while remaining hideable/showable through native Exo
  panel controls; verify the documented steps match the implemented behavior.
- [x] 3.2 Run `bash scripts/factory/checks.sh` and fix any test, lint,
  typecheck, or build failures; verify the command exits successfully.
- [x] 3.3 Verify against the Exo shell when available (or record that the shell
  was unavailable and list the exact manual checks): opening a material
  surfaces the Material panel instead of another plugin's panel, switching
  back to an open material tab surfaces it again, a manual hide stays hidden
  until the next open/focus, and live panel synchronization still works.

## Workflow follow-up

- Archive the change after spec, implementation, and archive review
  requirements are satisfied.
- Verify the archived result and baseline spec updates.
