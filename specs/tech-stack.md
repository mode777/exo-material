# Technical choices

## Stack
- Language/runtime: TypeScript in the browser; Node.js 22 for build/CI (Exo plugin deployment template); npm workspaces.
- Frameworks/libraries: Exo plugin template with vendored `@exo/plugin-sdk` (kept unmodified); React for editor UI; WebGPU with WGSL shaders for preview and map generation.
- Data/storage: Exo workspace files (`*.material.json`, source material folders, exported maps and `metadata.json`); no backend.
- Infrastructure/platform: Static site deployed to GitHub Pages; loaded as a cross-origin sandboxed Exo plugin iframe.

## Commands
- Install: `npm install`
- Build: `npm run build --workspace plugin`
- Test all: TBD (test runner not chosen yet)
- Test one: TBD
- Lint/typecheck: TBD
- Run: `npm run dev --workspace plugin` (serves `http://localhost:5175/`)

## Conventions
- All Exo shell communication goes through `@exo/plugin-sdk`; never hand-write envelopes, handshakes or messages.
- Never touch `exo.json` or `/.exo/**`; keep every page inside the plugin root; report dirty honestly; send content only through the save handler; write derived files only via `workspace:files`.
- Keep the vendored `sdk/` directory unmodified; style with `--exo-*` tokens, `followTheme()` and support dark/light plus high-contrast mapping.
- The manifest uses exactly the documented fields; permissions are `workspace:read`, `workspace:write`, `workspace:files`; `workspace:files` requires `engines.exo >= 0.14.0`.
- Exported `metadata.json` stays compatible with `ref/metadata.json`.

## Boundaries
- Always: validate graph/export inputs and surface actionable errors; preserve dirty buffers on external changes; use SDK APIs for shell and workspace file access.
- Ask first: manifest or permission changes, writing outside the intended export location, SDK/protocol changes, adding a non-WebGPU fallback.
- Never: touch `exo.json` or `/.exo/**`; hand-write protocol messages; silently overwrite a dirty buffer; weaken or remove tests.
