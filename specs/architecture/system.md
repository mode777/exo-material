# System architecture

## Context
| Neighbour | Direction | Data / protocol |
|---|---|---|
| Exo editor shell | both | Sandboxed iframe protocol through `@exo/plugin-sdk`: file editor registration, read/save lifecycle, dirty state, dispose, theme events, workspace file operations |
| Artist / technical artist | in/out | Node graph edits, preview interaction, export settings |
| Exo workspace | both | Read `*.material.json` projects and material source folders; write saved projects and exported map images + `metadata.json` |
| Browser WebGPU | out/in | WGSL pipelines render previews and export maps; requires `navigator.gpu` |
| Downstream 3D pipeline | out | Exported PNG/JPG PBR maps and `metadata.json` |

## Constraints
- WebGPU only — no WebGL or other fallback; environments without WebGPU show an actionable unsupported state (decision 2026-12-15).
- Runs as an untrusted cross-origin static plugin in a sandboxed iframe; no parent DOM access, no hand-written protocol, content leaves only through the save handler, derived workspace writes require `workspace:files`.
- Manifest permissions: `workspace:read`, `workspace:write`, `workspace:files`; `engines.exo >= 0.14.0`.
- Material Input nodes load a workspace material folder containing `metadata.json` and map images.
- Exported metadata matches the reference structure in `ref/metadata.json`; maps are square 1k/2k/4k in PNG or JPG.
- UI follows the shell theme (dark, light, high-contrast mapping) via SDK tokens.

## Building blocks
| Module | Responsibility | Depends on | Code / spec |
|---|---|---|---|
| Exo plugin integration | Manifest, controller/editor pages, registration, save/dirty lifecycle, theme and workspace adapters | `@exo/plugin-sdk` | `TBD` / `module-exo-plugin.md` |
| Node graph | Graph model, node catalog, validation, serialization, Material Input resolution | Exo workspace reads | `TBD` / `module-node-graph.md` |
| WebGPU renderer | Compile/evaluate graph on GPU, 2D map previews, PBR sphere preview, full-resolution map render | Node graph, WebGPU | `TBD` / `module-webgpu-renderer.md` |
| Exporter | Encode PNG/JPG maps, write sibling export folder, generate `metadata.json` | WebGPU renderer, node graph, `workspace:files` | `TBD` / `module-exporter.md` |
| Editor UI | Node editor surface, right-side preview panel, export controls, theme-styled layout | Node graph, renderer, exporter | `TBD` |

## Other concerns
- Risk: WebGPU availability inside the deployed cross-origin sandboxed Exo iframe must be verified early; if unavailable, show a clear unsupported state rather than silently falling back.
- Material state is persisted only through the Exo save handler; exports use `workspace:files` and must not open tabs or mark the material document dirty.
- Preview resolution should be lower than export resolution to keep interaction responsive; exact limits are TBD.

## Decisions
| Date | Decision | Why | Alternatives | Status |
|---|---|---|---|---|
| 2026-12-15 | WebGPU-only renderer | User selected WebGPU only for GPU rendering | WebGL2-first, WebGPU-only fallback variants | active |
| 2026-12-15 | `*.material.json` projects + sibling export folder | Fits Exo file editor save path and derived-file permission | Editor-only downloads, plugin-managed library | active |
| 2026-12-15 | Export metadata matches `ref/metadata.json` | Compatibility with Poly Haven-style metadata consumers | Own minimal schema, both formats | active |
