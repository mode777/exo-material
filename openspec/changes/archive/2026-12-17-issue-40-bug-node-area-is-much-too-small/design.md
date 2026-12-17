# Design

## Context

The ready editor renders `MaterialEditorApp` into `<div id="root">` from `plugin/editor.html`. `GraphEditor` is a flex column with a fixed-height toolbar and a `.graph-canvas` that uses `flex: 1; min-height: 0`. `MaterialEditorApp` wraps it in `.editor-frame` and `.app`, and `plugin/src/styles.css` gives `html`/`body` `height: 100%` and `.app` `height: 100%`.

The height chain is broken at `#root`: it has no height, so `.app`'s `height: 100%` resolves against an auto-height parent and behaves like `auto`. In that auto-height column, flex children with `flex: 1` and `min-height: 0` (`editor-frame`, `graph-editor`, `graph-canvas`) can collapse to their minimum content height, leaving the node canvas as a tiny strip beneath the toolbar. Additionally, the `@media (max-width: 860px)` rule pins `.graph-canvas` to `flex: none; height: 320px; min-height: 320px; max-height: 60vh`, which conflicts with filling the available editor height on narrow frames.

See `proposal.md` for motivation and `specs/material-editor/spec.md` for the required viewport behavior.

## Goals / Non-Goals

**Goals:**

- Restore a complete height chain from the page viewport through the mount root, app shell, editor frame, graph editor, and canvas so the canvas fills the remaining width and height after fixed editor chrome.
- Keep the canvas size bounded to the editor frame across resizes and independent of node count or coordinates.
- Remove the fixed-height narrow-layout canvas override so the canvas fills the editor frame at narrow widths too.
- Preserve existing pan/zoom, node editing, Exo shell layout, and the Material side panel.

**Non-Goals:**

- Changing graph layout constants, node coordinates, pan/zoom math, or auto-fit/auto-zoom behavior.
- Changing `MaterialEditorApp` DOM structure beyond what is strictly needed for the height chain.
- Changing the Material side panel's content or sizing contract.
- Changing theme tokens, project schema, manifest permissions, WebGPU previews, or export behavior.

## Decisions

### Complete the height chain from `#root` through `.app`

Add `#root { height: 100%; min-height: 0; }` alongside the existing `html, body { height: 100% }` rule, and ensure `.app` has `height: 100%; min-height: 0; width: 100%` (it already has `height: 100%`, `display: flex`, `flex-direction: column`, `overflow: hidden`). This makes `.app`'s percentage height resolve against the real viewport mount and lets its `flex: 1` descendants distribute the remaining height.

This approach preserves the existing flex layout already used by `.editor-frame`, `.graph-editor`, and `.graph-canvas`, and works inside Exo's frame iframe where the plugin document itself owns the viewport. Using viewport units (`100vh`/`100dvh`) on `.app` was considered but is unnecessary and can disagree with embedded/scroll containers; percentage propagation from `html`/`body`/`#root` is the standard fit.

Because `styles.css` is shared with the panel page, confirm the panel's `.app.sidebar-app { overflow: auto }` still scrolls its own content correctly after `#root` gains height. The panel fills the panel frame and scrolls internally; no panel layout or content changes are planned.

### Keep flex children shrinkable and remove the fixed narrow canvas height

Retain `min-height: 0` on `.editor-frame`, `.graph-editor`, and `.graph-canvas` so the canvas can shrink with the available space and remain bounded instead of expanding to node content. Give `.graph-canvas` a clear flex basis/height behaviour (`flex: 1 1 0; min-height: 0; height: auto`) so it claims remaining space below the toolbar.

Replace the narrow `@media (max-width: 860px)` canvas override: remove `flex: none`, the fixed `320px` height/min-height, and the `60vh` max-height, and let the canvas continue filling the editor frame. Keep only any narrow-width overflow handling needed for wrapped toolbar/alert rows; if the fixed chrome wraps so the editor frame cannot show all of it, the frame may scroll rather than collapsing the canvas. This satisfies the updated narrow-layout scenario while keeping the canvas bounded to the frame and usable via pan/zoom.

### Verify with stylesheet/contract tests plus existing editor tests

jsdom does not perform CSS flex layout, so unit tests cannot measure real canvas pixels. Add a focused test (alongside the existing stylesheet source checks in `plugin/src/theme.test.ts` or a small layout test) asserting the layout contract in `plugin/src/styles.css`: `html`, `body`, and `#root` carry the height chain; `.app`, `.editor-frame`, `.graph-editor`, and `.graph-canvas` keep their flex/min-height/overflow rules; the narrow media query no longer pins `.graph-canvas` to a fixed short height or `flex: none`; and only semantic `--exo-*` tokens are used. Keep the existing editor component tests passing to ensure the graph still renders and interactions work unchanged. Perform manual/browser confirmation in the Exo editor frame (or dev server) that the canvas fills the frame at desktop and narrow sizes and while resizing.

## Risks / Trade-offs

- [The Exo shell might mount the plugin page in a container that does not provide viewport height to `html`/`body`] → The plugin page is a standalone document loaded in Exo's frame/iframe, where `html`/`body` receive the frame viewport height; verify in the editor frame during implementation and adjust the mount container only if the shell wrapper differs.
- [Making `#root` full height could change panel scrolling] → `.app.sidebar-app` already has `overflow: auto`; verify the panel still scrolls and renders previews, and keep panel-specific layout untouched.
- [jsdom tests cannot catch a real flex collapse regression] → Combine CSS contract assertions with explicit browser/manual verification of desktop, resized, and narrow editor frames.
- [Removing the fixed narrow canvas height could make the canvas too short if toolbar and alerts fill a very small frame] → Keep `min-height: 0` so the canvas fills whatever space remains without overflowing the frame, and allow the frame to scroll only when fixed chrome cannot fit.

## Migration Plan

No migration is needed. The change is CSS/layout-only and reversible by reverting the stylesheet edits; project files, manifest, and shell integration remain unchanged.
