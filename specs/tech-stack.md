# Technical choices

## Stack
- Language/runtime: TypeScript (`strict`) in the browser; Node.js 22 for CI (deploy workflow); Node.js 24 used locally; npm workspaces with committed `package-lock.json`.
- Frameworks/libraries: Exo plugin template with vendored `@exo/plugin-sdk` 1.12.0 (kept unmodified); React 19; Vite 8 with `@vitejs/plugin-react`; WebGPU + WGSL with `@webgpu/types`; Vitest 5 with jsdom and `@testing-library/react`/`user-event` for unit/component tests; ESLint 10 with `typescript-eslint`.
- Data/storage: Exo workspace files (`*.material.json`, source material folders, exported maps and `metadata.json`); no backend.
- Infrastructure/platform: Static site built to `plugin/dist` and deployed to GitHub Pages (workflow build), loaded as a cross-origin sandboxed Exo plugin iframe. Dev server runs at `http://localhost:5175/`.

## Commands
- Install: `npm install` (CI uses `npm ci`)
- Build: `npm run build --workspace plugin` (root alias: `npm run build`)
- Test all: `npm test`
- Test one: `npm test --workspace plugin -- src/editor.test.ts`
- Lint/typecheck: `npm run lint`, `npm run typecheck`
- Run: `npm run dev --workspace plugin` (serves `http://localhost:5175/`)

## Conventions
- All Exo shell communication goes through `@exo/plugin-sdk`; never hand-write envelopes, handshakes or messages.
- Never touch `exo.json` or `/.exo/**`; keep every page inside the plugin root; report dirty honestly; send content only through the save handler; write derived files only via `workspace:files`.
- Keep the vendored `sdk/` directory unmodified; style with `--exo-*` tokens, `followTheme()` and support dark/light plus high-contrast mapping. Live `theme/changed` updates require `events:subscribe`.
- The manifest uses exactly the documented fields; permissions are `workspace:read`, `workspace:write`, `workspace:files`, `events:subscribe`, with `engines.exo >= 0.14.0`. Export writes use `workspace:files` via session helpers.
- Vite production base is `/exo-material/` for the GitHub Pages project site; development keeps `/`.
- Material projects use schema v1 (`plugin/src/graph/`); graph edits serialize to `*.material.json` through the session; invalid project JSON is reported without overwriting the file.
- Node editor UI uses custom React HTML cards plus an SVG wire layer; keep node/wire layout constants in `plugin/src/components/graphLayout.ts`.
- Preview evaluation plans and WGSL live in `plugin/src/webgpu/`; preview targets are fixed 256×256 `rgba8unorm` textures with one fragment pass per reachable output port and a final canvas blit; no WebGL fallback.
- Workspace image/material reads go through `MaterialEditorSession.readTextFile`/`readBinaryFile` (SDK `readFile` encoding `utf8`/`binary`, existing `workspace:read` permission); Material Input resolves Poly Haven-style `metadata.json` `selection.maps` with ARM R=AO, G=Roughness, B=Metalness.
- PBR sphere preview uses `pbrPlan.ts` (merged/deduped map plans) and `pbrShader.ts` (directionally lit sphere with solid map fallbacks); each preview panel owns its renderer instance.
- Map export lives in `plugin/src/export/` (`exportPaths.ts`, `imageEncode.ts`, `metadata.ts`, `exportMaterial.ts`) plus headless `WebGpuExportRenderer` in `plugin/src/webgpu/mapExporter.ts`; export writes `<base>_<suffix>_<resolution>.<format>` plus `metadata.json` into the sibling `<base>` folder and never dirties the project session.
- Exported `metadata.json` stays compatible with `ref/metadata.json`.

## Boundaries
- Always: validate graph/export inputs and surface actionable errors; preserve dirty buffers on external changes; use SDK APIs for shell and workspace file access.
- Ask first: manifest or permission changes, writing outside the intended export location, SDK/protocol changes, adding a non-WebGPU fallback.
- Never: touch `exo.json` or `/.exo/**`; hand-write protocol messages; silently overwrite a dirty buffer; weaken or remove tests.
