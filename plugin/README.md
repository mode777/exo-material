# Exo Material plugin

The Exo Material plugin is the Exo editor integration for a node-based PBR
material editor. It opens `*.material.json` projects in a frame editor, authors
graphs from procedural generators, image inputs, and Material Input nodes,
previews maps and a lit PBR sphere, and exports PBR maps (1k/2k/4k, PNG/JPG)
plus a Poly Haven-compatible `metadata.json` into a sibling export folder.

## Layout

```text
plugin/
  plugin.html, editor.html, panel.html   plugin runtime, frame editor, and panel entries
  public/exo-manifest.json               manifest, entry points, and permissions
  src/controller.ts, editor.tsx, session.ts  Exo shell integration and project lifecycle
  src/panel.tsx, panelBridge.ts          side panel and editor/panel communication
  src/graph/                             schema, catalog, and validation
  src/nodes/                             self-registering built-in node modules
  src/framework/                         node contract, registry, and shared utilities
  src/webgpu/                            preview and export rendering
  src/export/                            map and metadata export helpers
  src/components/                        React UI and graph layout
  src/assets/                            bundled HDRI and static assets
```

The plugin consumes the vendored `@exo/plugin-sdk` in `../sdk/`; see
[../sdk/README.md](../sdk/README.md) and [../sdk/AGENTS.md](../sdk/AGENTS.md).

## Commands

Run from the repository root:

```bash
npm install
npm run dev --workspace plugin     # http://localhost:5175/ with CORS
npm run build --workspace plugin   # typecheck + production build to plugin/dist
npm test                           # plugin Vitest suite
npm run typecheck
npm run lint
```

Deterministic checks run the same commands through
[`scripts/factory/checks.sh`](../scripts/factory/checks.sh):

```bash
bash scripts/factory/checks.sh
```

## Local shell testing

Follow the root README's
[Local test against the deployed Exo shell](../README.md#local-test-against-the-deployed-exo-shell)
steps to load the dev server manifest in the deployed Exo shell. Browser-level
E2E coverage uses the separate fake-shell harness described in
[../e2e/README.md](../e2e/README.md).

## Shared documentation and guidance

- [../README.md](../README.md) — repository overview, commands, and local shell testing.
- [../AGENTS.md](../AGENTS.md) — repository agent guidance and factory boundary.
- [AGENTS.md](AGENTS.md) — plugin-specific implementation guidance.
- [../docs/project-context.md](../docs/project-context.md) — stack, conventions, and boundaries.
- [../docs/architecture.md](../docs/architecture.md) — framework/node boundary and node extension contract.
- [../docs/requirements/](../docs/requirements/) — living requirements docs.
- [../ref/metadata.json](../ref/metadata.json) — reference exported metadata structure.

## Boundaries

- Communicate with the Exo shell only through the vendored `@exo/plugin-sdk`;
  never hand-write protocol envelopes, handshakes, or messages.
- Never touch `exo.json` or `/.exo/**`. Keep every page inside the plugin root,
  report dirty state honestly, send content only through the save handler, and
  write derived files only through `workspace:files`.
- Keep the manifest fields and permissions unchanged unless explicitly scoped.
  Preserve `/exo-material/` as the production Vite base and `/` for development.
- Rendering is WebGPU-only with an actionable unsupported state and no WebGL
  fallback for map generation, 2D previews, or export. The final PBR sphere
  display layer is presentation only.
- Do not modify `.github/`, `.opencode/`, `scripts/factory/`, or the vendored
  SDK source/config/tests unless an approved plan explicitly scopes it.
