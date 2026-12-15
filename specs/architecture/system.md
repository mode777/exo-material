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
- Manifest permissions: `workspace:read`, `workspace:write`, `workspace:files`, `events:subscribe`; `engines.exo >= 0.14.0`.
- Material Input nodes load a workspace material folder containing `metadata.json` and map images.
- Exported metadata matches the reference structure in `ref/metadata.json`; maps are square 1k/2k/4k in PNG or JPG.
- UI follows the shell theme (dark, light, high-contrast mapping) via SDK tokens; live theme events require `events:subscribe`.

## Building blocks
| Module | Responsibility | Depends on | Code / spec |
|---|---|---|---|
| Exo plugin integration | Manifest, controller/editor pages, registration, SDK save/dirty lifecycle, theme following | `@exo/plugin-sdk` | `plugin/public/exo-manifest.json`, `plugin/src/controller.ts`, `plugin/src/editor.tsx`, `plugin/src/session.ts` / `module-exo-plugin.md` |
| Editor UI | React editor shell, SVG/HTML node canvas, map + PBR sphere preview + validation/connections/export settings/export sidebar, status surface, theme-token styling | Exo plugin integration, node graph, WebGPU renderer, exporter | `plugin/src/components/MaterialEditorApp.tsx`, `GraphEditor.tsx`, `NodeCard.tsx`, `MapPreviewPanel.tsx`, `PbrSpherePanel.tsx`, `ExportPanel.tsx`, `graphLayout.ts` / `plugin/src/styles.css` |
| Node graph | Schema v1 parse/serialize/mutations, node catalog, structural validation, Material Input resolution (stage 04) | Exo workspace reads (stage 04) | `plugin/src/graph/` / `module-node-graph.md` |
| WebGPU renderer | WebGPU probe; preview planner, WGSL shader generation, procedural + workspace image/material source rendering, ping-pong map preview and PBR sphere preview; future export rendering | Node graph, WebGPU, Exo workspace reads | `plugin/src/webgpu/probe.ts`, `graphPlan.ts`, `shaderGen.ts`, `workspaceSources.ts`, `pbrPlan.ts`, `pbrShader.ts`, `previewRenderer.ts`, `plugin/src/components/MapPreviewPanel.tsx`, `PbrSpherePanel.tsx` / `module-webgpu-renderer.md` |
| Exporter | Render full-resolution maps, encode PNG/JPG, write sibling export folder and Poly Haven-compatible `metadata.json` via `workspace:files` | WebGPU renderer, node graph, `workspace:files` | `plugin/src/export/` (`exportPaths.ts`, `imageEncode.ts`, `metadata.ts`, `exportMaterial.ts`), `plugin/src/webgpu/mapExporter.ts`, `plugin/src/components/ExportPanel.tsx` / `module-exporter.md` |

## Other concerns
- Risk: WebGPU availability inside the deployed cross-origin sandboxed Exo iframe is probed at runtime; the probe reports an actionable unsupported/error state with no fallback. The deployed shell path is verified; interactive runtime observation in Exo remains unverified because manual Exo access was unavailable.
- Material state is persisted only through the Exo save handler; a dirty buffer is preserved on external conflict/change; save success only clears dirty when no newer edit arrived in flight.
- Exports use `workspace:files` without opening tabs or marking the material document dirty; map files write to the derived sibling folder and overwrite existing files on repeat export.
- Preview resolution should be lower than export resolution to keep interaction responsive; exact limits are TBD.

## Decisions
| Date | Decision | Why | Alternatives | Status |
|---|---|---|---|---|
| 2026-12-15 | WebGPU-only renderer | User selected WebGPU only for GPU rendering | WebGL2-first, WebGPU-only fallback variants | active |
| 2026-12-15 | `*.material.json` projects + sibling export folder | Fits Exo file editor save path and derived-file permission | Editor-only downloads, plugin-managed library | active |
| 2026-12-15 | Export metadata matches `ref/metadata.json` | Compatibility with Poly Haven-style metadata consumers | Own minimal schema, both formats | active |
| 2026-12-15 | Add `events:subscribe` to stage 01 manifest permissions | Required for live `theme/changed` updates through `followTheme()` | Initial theme only | active |
| 2026-12-15 | Use React 19, Vite 8, Vitest, ESLint + `tsc --noEmit` | Verified toolchain and template compatibility | Deferring checks, vanilla DOM UI | active |
| 2026-12-15 | Custom React HTML nodes + SVG wires for graph editing | Minimal dependencies and full `--exo-*` theme control; jsdom-testable | External graph library | active |
| 2026-12-15 | Project schema v1 with `nodes`/`connections`/`exportSettings` | Stable round-trip persistence and future versioning point | Ad-hoc raw JSON textarea | active |
| 2026-12-15 | Preview evaluates one fragment pass per reachable output port at 256×256 + final blit | Simple deterministic preview; source textures are copied/channel-extracted into the same target format | Mega-shader, CPU rendering | active |
| 2026-12-15 | Material metadata uses Poly Haven-style `selection.maps` with ARM R/G/B = AO/Roughness/Metalness | Matches `ref/metadata.json` and real material folders | Arbitrary folder scan, separate plugins per naming scheme | active |
| 2026-12-15 | PBR sphere preview uses a self-contained directional Cook-Torrance shader with solid fallbacks | No IBL assets required; works with partial map sets | IBL environment, require all maps | active |
| 2026-12-15 | Map export writes `<base>_<suffix>_<resolution>.<format>` to sibling `<base>` folder via workspace files | Deterministic names shared with metadata; workspace-native output | Browser downloads, plugin-managed library | active |
| 2026-12-15 | Export writes `metadata.json` after map files with MD5 hashes and reference-shaped selection/files | Single export produces a complete Poly Haven-compatible package consistent with written bytes | Separate metadata step, separate metadata-only download | active |
