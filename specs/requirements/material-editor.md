# Feature: Material editor
A node-based Exo plugin for authoring PBR materials and exporting their texture maps and metadata.

## Requirements
- `MAT-OPEN` — Open material projects in the editor.
  Rationale: Artists organize materials as workspace files and expect them to open like other Exo documents.
  Fit criterion: Opening a `*.material.json` file in Exo mounts the node editor frame and displays its saved graph.
  When a user opens a `*.material.json` file in Exo, the material editor shall load and display the saved node graph in a frame.

- `MAT-SAVE` — Save graph edits back to the material project.
  Rationale: Graph edits must persist without losing work or silently overwriting external changes.
  Fit criterion: Saving writes the current graph to the `*.material.json` file, dirty state clears on success, and a conflict keeps the tab dirty and buffer intact.
  When the user saves a material project, the material editor shall send the current graph through the Exo save handler and reflect the save result in dirty state.

- `MAT-NODES` — Provide the v1 node catalog.
  Rationale: Artists need procedural, image and material sources combined through common operations to build maps.
  Fit criterion: The graph supports procedural generators (noise, Voronoi, gradients, patterns), image inputs, Material Input, filters/blends/color ramps, math/channel operations and PBR map outputs.
  The material editor shall provide procedural generator, image input, Material Input, filter/blend/color-ramp, math/channel and map output nodes.

- `MAT-MATERIAL-INPUT` — Expose a material folder as a stack and individual map outputs.
  Rationale: Artists reuse existing material map stacks while routing individual maps or channels into their graph.
  Fit criterion: A Material Input pointing at a workspace folder with `metadata.json` exposes the full map stack and individual maps/channels as connectable image outputs.
  When a Material Input node references a workspace material folder containing `metadata.json` and map images, the material editor shall expose the map stack and individual maps/channels as image outputs.

- `MAT-GRAPH-VALIDATE` — Validate graph and sources before rendering or export.
  Rationale: Invalid connections or missing source maps must fail clearly instead of producing broken exports.
  Fit criterion: Missing outputs, type-incompatible connections or unreadable Material Input sources are reported to the user and block export.
  If a graph or Material Input source is incomplete or invalid, then the material editor shall report the problem and block export.

- `MAT-PREVIEW-MAP` — Show 2D map previews.
  Rationale: Artists need immediate visual feedback for the active map while editing.
  Fit criterion: The right-side panel renders the selected map preview and updates after graph edits.
  While editing a material, the material editor shall render the selected map output in a 2D preview in the right side panel.

- `MAT-PREVIEW-PBR` — Show a lit PBR sphere preview.
  Rationale: Artists need to judge how generated maps read together as a material.
  Fit criterion: The right-side panel renders a real-time lit PBR sphere using the generated PBR maps and updates after graph edits.
  While editing a material, the material editor shall render a lit PBR sphere preview in the right side panel using the generated maps.

- `MAT-WEBGPU` — Require WebGPU and report unsupported environments.
  Rationale: Rendering and map generation are WebGPU-only by project decision.
  Fit criterion: When `navigator.gpu` or device initialization is unavailable, the editor shows an actionable unsupported/error state and does not fall back to another backend.
  If WebGPU is unavailable or device initialization fails, then the material editor shall display an actionable error state without falling back to another rendering backend.

- `MAT-EXPORT-MAPS` — Export the PBR map set.
  Rationale: Artists need individual texture maps consumable by downstream 3D pipelines.
  Fit criterion: Export renders and writes the configured PBR map outputs (Base Color/Diffuse, Normal OpenGL, Roughness, Metalness, AO, Height/Displacement) to the export folder.
  When the user starts an export, the material editor shall render and write the configured PBR map images into the sibling export folder.

- `MAT-EXPORT-SETTINGS` — Support output resolution and image formats.
  Rationale: Different pipelines need different texture budgets and compression tradeoffs.
  Fit criterion: The user can select square 1k, 2k or 4k resolution (default 2k) and PNG or JPG with JPG quality control before export.
  The material editor shall let the user choose 1k, 2k or 4k square resolution and PNG or JPG with quality control for an export.

- `MAT-EXPORT-METADATA` — Export compatible `metadata.json`.
  Rationale: Downstream tools rely on a Poly Haven-style material description alongside the maps.
  Fit criterion: Export writes `metadata.json` with `schemaVersion`, `generator`, `source`, `selection` and `files` map entries compatible with the structure in `ref/metadata.json`.
  When an export completes, the material editor shall write a `metadata.json` compatible with the reference structure in `ref/metadata.json`.

- `MAT-EXPORT-WORKSPACE` — Write exports via workspace files without disturbing the project tab.
  Rationale: Exports are derived artifacts and must respect Exo permission and dirty-state boundaries.
  Fit criterion: Exported files appear in the sibling export folder via `workspace:files` without opening document tabs or marking the material project dirty; workspace write errors are surfaced.
  When export writes files to the workspace, the material editor shall use `workspace:files` and leave the material project tab state unchanged.

- `MAT-THEME` — Follow the Exo shell theme.
  Rationale: The editor surface must stay readable and consistent with the shell in dark, light and high-contrast modes.
  Fit criterion: Background, text, inputs, focus and selection use `--exo-*` tokens, follow `followTheme()` updates, and map high-contrast to the editor library's theme model.
  While mounted in the shell, the material editor shall apply and follow the shell theme using SDK tokens.
