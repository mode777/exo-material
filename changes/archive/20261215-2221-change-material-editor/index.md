# Multi-stage change: material-editor
Status: synced
Created: 2026-12-15

## 1. Proposal
The repo has a confirmed nanospec baseline and reference material metadata (`ref/metadata.json`), but no implementation yet. Building the Exo material editor in one change would combine shell integration, graph editing, WebGPU rendering, previews, map export and metadata export — too large to verify safely. Deliver it in independently verifiable stages, starting by de-risking the Exo plugin shell and WebGPU availability in the deployed sandboxed iframe.

## 2. Goals & Non-Goals
- Goals: fulfill the baseline material-editor requirements (`MAT-*`) through staged, independently verifiable outcomes; open and save `*.material.json` projects in Exo; author and render node graphs on WebGPU; preview maps and a PBR sphere; export PNG/JPG maps at 1k/2k/4k with compatible `metadata.json`.
- Non-goals: 3D modeling or UV editing, general image editing, asset marketplace, non-WebGPU fallback, remote sync.

## Decisions
- WebGPU-only renderer with an actionable unsupported state — user decision; no WebGL fallback.
- Material projects are `*.material.json` frame editor documents; exports go to a sibling folder via `workspace:files` — fits Exo save and derived-file boundaries.
- Exported `metadata.json` matches `ref/metadata.json` structure.
- Stage 01 verifies the plugin shell and WebGPU inside the deployed Exo shell before graph work.
- Stage seams split by capability: graph/persistence, procedural rendering + 2D preview, image/Material Inputs, PBR sphere preview, map export, metadata export.

## Roadmap
- [x] 01-plugin-shell-webgpu-smoke: Exo plugin scaffold opens/saves `*.material.json` in a themed frame editor with honest dirty lifecycle and shows WebGPU availability/unsupported state — depends on: none — synced
- [x] 02-graph-editor-and-save: Author, validate, save and reload the v1 node graph (nodes, connections, parameters, export settings) as `*.material.json` — depends on: 01 — synced
- [x] 03-procedural-webgpu-map-preview: Evaluate procedural generators, filters/blends/ramps, math/channel nodes and map outputs on WebGPU and show the selected map in the right-side 2D preview — depends on: 02 — synced
- [x] 04-image-and-material-inputs: Image input and Material Input nodes load workspace material folders (`metadata.json` + map images), expose the map stack and individual maps/channels, and feed graph/preview — depends on: 03 — synced
- [x] 05-pbr-sphere-preview: Render a real-time lit PBR sphere in the right-side panel from generated PBR maps — depends on: 04 — synced
- [x] 06-map-export: Export configured PBR maps as PNG/JPG at 1k/2k/4k into the sibling export folder via `workspace:files` without dirtying or opening project tabs — depends on: 05 — synced
- [x] 07-metadata-export: Write Poly Haven-compatible `metadata.json` alongside exported maps and verify the end-to-end material workflow — depends on: 06 — synced

Each numbered stage is a change document using `change.md`. Detail only the next stage whose dependencies are synced.
