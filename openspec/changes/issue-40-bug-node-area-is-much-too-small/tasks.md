# Tasks

## 1. Editor height chain and canvas sizing

- [ ] 1.1 Update `plugin/src/styles.css` so `#root` has `height: 100%`/`min-height: 0` alongside the existing `html, body` height, and ensure `.app` keeps `height: 100%`, `min-height: 0`, and full width; verify with a focused stylesheet test (e.g. in `plugin/src/theme.test.ts` or a new layout test) asserting the height chain reaches `#root` and `.app`, and run `npm test --workspace plugin -- theme` (or the new test file) to confirm it passes.
- [ ] 1.2 Update `.editor-frame`, `.graph-editor`, and `.graph-canvas` flex/sizing rules in `plugin/src/styles.css` so the canvas uses `flex: 1 1 0`, `min-height: 0`, `height: auto`, and fills remaining editor frame space without growing with node content; verify with the stylesheet test asserting the bounded flex rules and with existing `MaterialEditorApp.test.tsx` graph rendering tests passing.
- [ ] 1.3 Replace the `@media (max-width: 860px)` `.graph-canvas` override in `plugin/src/styles.css` (remove `flex: none`, fixed `320px` height/min-height, and `60vh` max-height) so narrow editor frames still fill available height while remaining bounded to the frame; verify with a stylesheet test asserting the narrow rule no longer pins the canvas to a fixed short height and retains `--exo-*` theme tokens only.
- [ ] 1.4 Confirm the shared `#root`/`.app` height styling does not regress the native Material panel's `.sidebar-app` internal scrolling; verify by running the existing panel/sidebar tests (`plugin/src/components/MaterialSidebarApp.test.tsx`, `plugin/src/components/MaterialEditorApp.test.tsx`, and `plugin/src/theme.test.ts`) and observing the panel scrolls its content when overflowing.

## 2. Integration verification

- [ ] 2.1 Run `bash scripts/factory/checks.sh` and verify `npm test`, `npm run lint`, `npm run typecheck`, and `npm run build` all pass, with no changes under `sdk/`, manifest, project schema, WebGPU previews, or export code.
- [ ] 2.2 Verify the observable layout behavior in the dev server or Exo editor frame: at desktop and narrow widths the node canvas fills all remaining space below the graph toolbar in both width and height, resizes with the frame/window, never collapses to a short strip or grows when nodes are added/moved, and the Material side panel remains unchanged. Confirm pan/zoom and node interactions still work and capture the verification notes in the change/PR summary.

## Workflow follow-up

- Archive the change after the project's review requirements are satisfied.
- Verify the archived result.
