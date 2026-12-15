# Exo Material

Node-based material editor delivered as an Exo editor plugin. It opens `*.material.json` material projects in a frame editor and will generate and export PBR texture maps with metadata.

## Repository layout

```text
sdk/       vendored @exo/plugin-sdk (keep unmodified)
plugin/    Exo plugin pages and source
specs/     nanospec baseline documentation
changes/   nanospec change plans and archive
ref/       reference material metadata
```

## Commands

```bash
npm install
npm run dev --workspace plugin     # serves http://localhost:5175/ with CORS
npm run build --workspace plugin   # typecheck + production build to plugin/dist
npm test
npm run typecheck
npm run lint
```

## Local test against the deployed Exo shell

1. Run `npm run dev --workspace plugin`.
2. Open <https://mode777.github.io/exo-editor/> in Chrome or Edge and open a local folder as the workspace.
3. Add `http://localhost:5175/exo-manifest.json` as a plugin through the Extensions view/settings raw editor, or add it to the workspace `exo.json`.
4. Approve consent and open or create a `*.material.json` file.
5. Verify the frame editor loads the file, edits mark the tab dirty, Save persists through the shell, and external changes do not overwrite a dirty buffer.
6. Check the WebGPU panel: a WebGPU-capable browser shows a cleared canvas and adapter info; an unsupported environment shows an actionable error with no fallback.
7. Toggle the Exo shell theme between dark, light and high contrast and confirm the editor surface follows.

## Deploy

`.github/workflows/deploy.yml` builds `plugin/dist` and deploys it to GitHub Pages when `main` is pushed. The deployed manifest URL is `https://mode777.github.io/exo-material/exo-manifest.json`.
