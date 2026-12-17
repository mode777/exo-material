# Exo Material

Node-based material editor delivered as an Exo editor plugin. It opens `*.material.json` material projects in a frame editor and generates and exports PBR texture maps with metadata.

## Repository layout

```text
sdk/              vendored @exo/plugin-sdk (keep unmodified)
plugin/           Exo plugin pages and source
openspec/         OpenSpec baseline specs and change archive
scripts/factory/  deterministic checks and factory automation scripts
.github/          issue forms, factory workflows, Pages deploy
.opencode/agents/ factory role agents
.agents/skills/   project-scoped OpenSpec skills
ref/              reference material metadata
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

## AI factory

This repository uses the lightweight GitHub-native AI factory (from [mode777/ai-factory](https://github.com/mode777/ai-factory)) with OpenSpec. Issues are clarified and planned into OpenSpec changes before implementation, and human approvals gate the spec, implementation, and archive pull requests.

One-time GitHub setup (run from a checkout authenticated with `gh`):

```bash
gh secret set OPENCODE_API_KEY --repo OWNER/REPO
scripts/factory/setup-repo.sh --protect
# Optional additional approvers:
gh variable set FACTORY_APPROVERS --repo OWNER/REPO --body "alice,bob"
```

- Project context and OpenSpec rules live in `openspec/config.yaml`.
- Baseline capabilities live in `openspec/specs/`.
- Deterministic checks live in `scripts/factory/checks.sh` and run `npm test`, `npm run lint`, `npm run typecheck`, and `npm run build`.
- The Builder/Verifier workflow merges the latest `main` before verification. If that produces conflicts, the Builder resolves them in the working tree while preserving both changes, then checks and independent verification run again.
- Open a **Factory feature request** or **Factory bug report** issue, then apply the `factory:intake` label to start the Clarifier. Use `/factory clarify`, `/factory ready`, and `/factory review` as described in the factory README.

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
