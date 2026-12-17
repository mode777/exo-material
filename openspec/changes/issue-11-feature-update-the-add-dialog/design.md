# Design

## Context

See `proposal.md` - Why. The graph toolbar in `plugin/src/components/GraphEditor.tsx` currently renders an **Add node** `<label>` with a `<select>` populated from `NODE_DEFINITIONS` (option text `${label} (${category})`) and a separate primary **Add node** button. The select keeps a local `nodeType` state (default `'noise'`), and the button calls `addNode(project, nodeType)` through `onChange`. `NodeCategory` in `plugin/src/graph/types.ts` already defines the eight categories: `generator`, `input`, `filter`, `blend`, `ramp`, `math`, `channel`, and `output`. `NODE_DEFINITIONS` in `plugin/src/graph/catalog.ts` has labels and categories for every node, and `addNode` already supplies default parameters and automatic placement.

The toolbar is styled with `.graph-toolbar` in `plugin/src/styles.css` using `--exo-*` tokens. Existing tests in `plugin/src/components/MaterialEditorApp.test.tsx` drive node creation through the old `Node type to add` select and **Add node** button.

## Goals / Non-Goals

**Goals:**

- Replace the single select-and-button add flow with one disclosure menu per `NodeCategory`, showing readable category labels and that category's node labels.
- Keep node creation on the existing `addNode(project, type)` path so default params, placement, dirty tracking, serialization, and schema v1 stay unchanged.
- Make the menus single-open, dismissible by item selection, re-activation, Escape, or outside click, and fully usable from the keyboard with clear accessible names and expanded state.
- Theme the new controls with existing `--exo-*` tokens and leave the toolbar's connection hint and cancel action intact.

**Non-Goals:**

- Adding, removing, or reordering node definitions, categories, labels, parameters, or ports in the catalog.
- Changing node placement rules, the graph canvas, node cards, preview/export behavior, project schema, or manifest permissions.
- Building drag-and-drop node creation, search/filtering across nodes, submenus, or a custom combobox/menu widget.
- Changing the connection workflow or the existing `role="alert"` graph error area.

## Decisions

### Derive category controls from the existing catalog

Define a UI-only ordered list of category labels in `GraphEditor.tsx` (or a small component-local helper) covering all eight `NodeCategory` values in catalog order, and derive each menu's node items by filtering `NODE_DEFINITIONS` by category. This keeps node definitions and catalog exports untouched while guaranteeing every category has a trigger and every catalog node appears under its own category. Alternatives considered: adding category metadata to `catalog.ts` (unnecessary catalog change) and hardcoding node type lists in the component (would drift from the catalog).

### Use a disclosure popover with native buttons

Each category renders a wrapper containing a native `type="button"` trigger whose visible label is the category label, plus a conditional popover when that category is open. The trigger exposes `aria-expanded` and `aria-controls` pointing at the popover, and the popover uses a labelled `role="group"` container holding one native `type="button"` per node label. This disclosure pattern gives correct accessible names, expanded state, Tab traversal, and Enter/Space activation without implementing the full ARIA menu roving-focus and typeahead keyboard model. Alternatives considered: `role="menu"`/`role="menuitem"` (more custom keyboard handling for little benefit at this size) and a native `<select>` per category (still requires a second add action and does not match the requested menu interaction).

Clicking or activating a trigger sets `openCategory` to that category, or to `null` when it is already open. Selecting a node calls the existing `addNode(project, type)` path through `onChange`, clears the graph message as the old add handler did, and closes the menu. Switching categories replaces `openCategory`, so only one popover renders at a time.

### Handle Escape and outside clicks with a document listener only while open

While a category is open, a `useEffect` attaches `keydown` and `mousedown` listeners to `document`. An Escape press closes the menu and focuses the trigger for the previously open category using stored trigger refs. A mousedown outside the add-menu container closes the menu; clicks inside the container (another category trigger or a menu item) are handled by their button actions. The listeners are removed when the menu closes or the component unmounts. Using `mousedown` keeps behavior consistent in browsers and jsdom tests.

### Style with existing toolbar and theme tokens

Add a small set of `.node-add-menu`-prefixed classes in `plugin/src/styles.css`. The wrapper is `position: relative`; the popover is absolutely positioned below its trigger with a column of full-width buttons, a surface background, border, and radius drawn from existing tokens such as `--exo-surface`, `--exo-surface-hover`, `--exo-border`, and `--exo-radius`. Triggers and items reuse the existing button styling and rely on the global `:focus-visible` rule, with no hardcoded theme colors. Because `.graph-toolbar` does not clip overflow, the popover can overlay the canvas without changing toolbar layout. The existing pending connection hint and **Cancel connection** button remain rendered in their current order after the category controls.

### Update graph editor tests around the new flow

The existing add-node test currently targets the removed select and **Add node** button. Update it to open a category and choose a node while preserving its assertions for default parameters, dirty state, save content, and clearing dirty state. Add focused cases for all eight category buttons, category-only node lists, single-open switching, selecting closes the menu, re-activating the trigger closes it, Escape restores focus, outside click closes, keyboard activation, expanded state/accessible names, and connection controls remaining available. These tests exercise observable behavior through Testing Library queries rather than internal state.

## Risks / Trade-offs

- [Document-level Escape/outside listeners leak or fire after unmount] → Register them only while `openCategory` is non-null and remove them in the effect cleanup; component unmount cleans up.
- [Clicking a category trigger triggers both the outside handler and its click handler] → Treat the add-menu container as inside, so the outside handler ignores trigger clicks and the trigger's own click handler owns switching/toggling.
- [Popover is clipped by toolbar or canvas stacking] → Keep the popover absolutely positioned relative to its wrapper, give it a modest z-index, and verify toolbar wrapping at narrow widths; `.graph-toolbar` has no overflow clipping today.
- [Accessible-name collisions between category labels and other toolbar controls] → Use exact native button text for triggers and node labels for items; existing connection controls use distinct text/aria-labels, and tests query roles by name.
- [Tests break because the old select/button is intentionally removed] → Update the existing node-add test to the category-menu flow without dropping its save/dirty/schema assertions, and add coverage for dismissal and keyboard behavior.
- [Hardcoded colors regress dark/light/high-contrast themes] → Use only existing `--exo-*` tokens and existing button classes for the new controls.

## Migration Plan

No data or schema migration is required; the change is UI-only and existing projects load unchanged. Rollback consists of reverting the GraphEditor toolbar markup/state, the new CSS classes, and the corresponding test updates. No manifest, SDK, catalog, or storage changes need coordinating.
