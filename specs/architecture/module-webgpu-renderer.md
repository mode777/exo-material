# Module: WebGPU renderer
Purpose: Execute material graphs on WebGPU for previews and exported maps | Code: `TBD`

## Responsibilities
- Compile/evaluate graph nodes into WGSL compute/render pipelines and produce the requested PBR map outputs.
- Render 2D previews of the selected map and a real-time lit PBR sphere in the right-side panel.
- Render full-resolution maps (1k/2k/4k square) for export and read back pixels for encoding.

## Interface
- Graph + output map + resolution → rendered texture/pixels; errors: WebGPU unavailable, adapter/device loss and shader compilation failures surface as actionable UI messages.
- Preview renders at reduced resolution; export renders at the selected 1k/2k/4k resolution.

## Relevant details (optional)
- WebGPU-only constraint: require `navigator.gpu`; no WebGL fallback.
- Verify WebGPU availability inside the deployed Exo cross-origin sandboxed iframe early (risk).
- Resource limits, texture formats and readback strategy are TBD.

## Dependencies (optional)
- Uses: Node graph, Browser WebGPU
- Used by: Editor UI, Exporter

## Decisions (optional)
| Date | Decision | Why | Alternatives | Status |
|---|---|---|---|---|
| 2026-12-15 | WebGPU + WGSL for preview and map generation | User selected WebGPU only | WebGL2-first, WebGL2 fallback | active |
