# Project context

This repository uses the lightweight GitHub AI factory (from the `ai-factory`
template). Issues are clarified, planned in an issue comment, implemented,
reviewed automatically, and then gated by human PR approval.

## Project

Exo Material — a node-based PBR material editor delivered as an Exo plugin. It
opens `*.material.json` material projects in an Exo frame editor, authors graphs
from procedural generators, image inputs, and Material Input nodes, previews
maps and a lit PBR sphere, and exports PBR maps (1k/2k/4k, PNG/JPG) plus a
Poly Haven-compatible `metadata.json` into a sibling export folder. Scope
excludes 3D modeling/UV editing, general image editing, marketplaces, non-PBR
pipelines, and any non-WebGPU rendering fallback.

## Stack and layout

- TypeScript (strict), React 19, Vite 8, Vitest 5 with jsdom and Testing
  Library, ESLint 10 with typescript-eslint, WebGPU + WGSL with
  `@webgpu/types`; npm workspaces; Node.js 22 for the Pages deploy workflow.
- `sdk/` is the vendored `@exo/plugin-sdk` 1.12.0 and must stay unmodified.
- `plugin/` holds the Exo plugin pages and source: shell integration in
  `plugin/src/controller.ts`, `editor.tsx`, `session.ts`; schema/catalog/
  validation in `plugin/src/graph/`; preview and export rendering in
  `plugin/src/webgpu/`; map export helpers in `plugin/src/export/`; UI and
  graph layout in `plugin/src/components/`; manifest in
  `plugin/public/exo-manifest.json`.
- `ref/metadata.json` is the reference structure for exported metadata.
- Project-specific hook scripts live under `scripts/factory/` and are
  documented in `docs/factory-hooks.md`: `checks.sh` (deterministic checks),
  `e2e.sh` (`npm run e2e`), and `post_merge.sh` (dispatches `deploy.yml`).
- Living requirements docs live in `docs/requirements/`; architecture docs live
  in `docs/architecture.md`.
- Deterministic checks live in `scripts/factory/checks.sh` (`npm test`,
  `npm run lint`, `npm run typecheck`, `npm run build`). E2E checks live in
  `scripts/factory/e2e.sh` (`npm run e2e`) and run automatically after
  deterministic checks pass on a conflict-free factory branch. Dev server
  command is `npm run dev --workspace plugin`.

## Project conventions and boundaries

- All Exo shell communication goes through the vendored `@exo/plugin-sdk`;
  never hand-write envelopes, handshakes, or protocol messages.
- Never touch `exo.json` or `/.exo/**`. Keep every page inside the plugin
  root, report dirty state honestly, send content only through the save
  handler, and write derived files only through `workspace:files`.
- Manifest uses exactly the documented fields and permissions
  `workspace:read`, `workspace:write`, `workspace:files`,
  `events:subscribe`, with `engines.exo >= 0.14.0`. Literal Vite production
  base is `/exo-material/`; development keeps `/`.
- Material projects use schema v1 (`nodes`, `connections`,
  `exportSettings`); invalid project JSON is reported without overwriting the
  file. Preserve a dirty buffer on external changes.
- Node editor uses custom React HTML cards plus an SVG wire layer; keep
  layout constants in `plugin/src/components/graphLayout.ts`.
- Rendering is WebGPU-only with an actionable unsupported state and no WebGL
  fallback. Previews use fixed 256x256 `rgba8unorm` targets with one fragment
  pass per reachable output port and a final blit; the PBR sphere uses
  `pbrPlan.ts` and a directional Cook-Torrance shader in `pbrShader.ts`.
- Workspace image/material reads use SDK `readFile` (`utf8`/`binary`) through
  `MaterialEditorSession`. Material Input resolves Poly Haven-style
  `selection.maps` with ARM channels R=AO, G=Roughness, B=Metalness.
- Map export writes `<base>_<suffix>_<resolution>.<format>` plus
  `metadata.json` into the sibling `<base>` folder and never dirties or opens
  the project session. Exported metadata stays compatible with
  `ref/metadata.json`.
- Theme styling uses `--exo-*` tokens, `followTheme()`, and dark/light/
  high-contrast mapping; live theme changes require `events:subscribe`.
- Always validate inputs and surface actionable errors. Do not change the
  manifest/permissions, write outside the intended export location, change the
  SDK/protocol, or add a non-WebGPU fallback unless the approved plan explicitly
  requires it; never weaken or remove tests.

## Factory files

Factory files live in `.github/`, `.opencode/`, and `scripts/factory/`.
Implementation changes must not modify them unless the human-authored issue
explicitly asks to change the factory itself.
