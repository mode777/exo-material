# Tasks

## 1. Category add menus in the graph toolbar

- [x] 1.1 In `plugin/src/components/GraphEditor.tsx`, add a UI-only ordered category label mapping covering all eight `NodeCategory` values (Generator, Input, Filter, Blend, Ramp, Math, Channel, Output) and group node items by filtering the existing `NODE_DEFINITIONS`; verify with a component test that all eight category buttons render in the toolbar and that the old `Node type to add` select and separate **Add node** button are gone.
- [x] 1.2 Replace the old add-node markup with one native trigger button per category plus a conditional disclosure popover of native node-label buttons using `aria-expanded`/`aria-controls` and a labelled `role="group"` container; verify with a component test that activating **Input** shows only Image Input and Material Input.
- [x] 1.3 Wire node item activation to the existing `addNode(project, type)`/`onChange` path, close the menu on selection, and preserve clearing the graph message; update the existing add-node test to choose a node through its category menu and verify default parameters, automatic placement, dirty state, save content, and schema v1.
- [x] 1.4 Track the single open category in component state so activating another category switches menus, re-activating the open category closes it without adding a node, and selecting a node closes it; verify each behavior with focused tests in `plugin/src/components/MaterialEditorApp.test.tsx`.
- [x] 1.5 Add Escape and outside-click dismissal while a menu is open: attach document `keydown`/`mousedown` listeners only while open, close on Escape and return focus to the triggering category button, close on outside mousedown, and remove listeners on close/unmount; verify focus restoration, outside-click closure, and no duplicate/leaked dismissal behavior with tests.

## 2. Accessibility, theme styling, and connection controls

- [x] 2.1 Add `.node-add-menu`-prefixed styles in `plugin/src/styles.css` for the trigger wrapper and absolutely positioned popover using only existing `--exo-*` tokens and existing button/focus styling; verify with the relevant theme/test checks and review that no hardcoded theme colors were introduced.
- [x] 2.2 Add keyboard and accessible-name tests using native button interaction (for example `@testing-library/user-event`) covering opening the focused category button with Enter or Space, selecting a node item with Enter or Space, and exposing the category button's **Input** accessible name with collapsed-to-expanded state plus node item names such as **Material Input**.
- [x] 2.3 Keep the pending connection hint and **Cancel connection** button rendered unchanged alongside the category buttons; extend or add editor tests to verify the hint and cancel button remain available while a connection is pending and canceling clears the pending connection without changing graph content.

## 3. Verification

- [x] 3.1 Run `bash scripts/factory/checks.sh` and verify `npm test`, `npm run lint`, `npm run typecheck`, and `npm run build` all pass with no changes to `sdk/`, manifest permissions, project schema, or node catalog definitions.

## Workflow follow-up

- Archive the change after the project's review requirements are satisfied.
- Verify the archived result.
