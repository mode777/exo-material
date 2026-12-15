# Exo Material
> A node-based material editor delivered as an Exo plugin that lets artists build PBR materials and export texture maps with metadata.

## Scope
- In: Exo plugin UI for node-graph material authoring; procedural, image and Material Input sources; 2D map previews and a PBR sphere preview in the right side panel; WebGPU-based map generation; `*.material.json` material projects in the Exo workspace; export of PBR maps as PNG/JPG at 1k/2k/4k plus Poly Haven-compatible `metadata.json` into a sibling folder.
- Out: 3D modeling or UV editing; general-purpose image editing; asset hosting or marketplace; non-PBR pipelines; WebGL or non-WebGPU rendering fallback.

## Users
- Artist / technical artist working in Exo: builds PBR material graphs, previews them, and exports usable map sets and metadata.
- Downstream 3D pipeline consumer (secondary): consumes the exported map images and `metadata.json`.

## Goals
- Open a `*.material.json` project directly in Exo's node editor and save graph edits back to the workspace.
- Author materials from procedural generators, image inputs, and Material Input nodes loaded from a workspace material folder.
- Preview maps and a lit PBR sphere in the right side panel while editing.
- Export the PBR map set at a chosen 1k/2k/4k resolution and PNG/JPG format, with `metadata.json` matching the structure in `ref/metadata.json`.
- Follow Exo shell constraints, permissions, save lifecycle and theme.

## Non-goals
- 3D scene or mesh editing.
- Non-WebGPU rendering fallback in v1.
- Cloud sync or a remote asset library.

## Glossary
- Material project: a `*.material.json` file storing the node graph and settings; opened by the Exo plugin.
- Material Input: a node representing a workspace material folder (a stack of image maps plus `metadata.json`) that also exposes individual maps/channels as image outputs.
- Map output: an output producing one exported PBR map such as Base Color/Diffuse, Normal (OpenGL), Roughness, Metalness, AO or Height/Displacement.
- Export folder: sibling folder next to the material project where exported map images and `metadata.json` are written via `workspace:files`.
- Metadata JSON: exported `metadata.json` compatible with the reference structure in `ref/metadata.json`.
