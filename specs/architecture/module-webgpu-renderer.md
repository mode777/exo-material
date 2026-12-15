# Module: WebGPU renderer
Purpose: Execute material graphs on WebGPU for previews and exported maps; stage 01 provides the capability probe | Code: `plugin/src/webgpu/probe.ts`, `plugin/src/components/WebGpuProbe.tsx`

## Responsibilities
- `probeWebGpu(canvas, options)` requests a GPU adapter/device, creates a `webgpu` canvas context, configures it with the preferred format, clears the canvas to a visible color and waits for submitted work; reports adapter info and disposes device/context on request.
- `WebGpuProbe` React panel runs the probe on mount, displays checking/success/error state plus the canvas, and disposes the handle on unmount.
- Future stages add WGSL graph evaluation, 2D map previews, a PBR sphere preview and full-resolution export rendering.

## Interface
- `probeWebGpu(canvas, { gpu? }) → Promise<{ result, dispose }>`; `result` has `ok`, `stage` (`gpu|adapter|device|context|configure|render|done`), `message`, optional `adapterInfo`.
- Injecting `gpu` (defaults to `navigator.gpu`) makes failure paths testable; missing `navigator.gpu`, null/rejected adapter, device failure, context failure, configure failure and render failure return actionable messages with no fallback.
- Errors: all failure messages state WebGPU is required and no WebGL fallback is provided.

## Relevant details (optional)
- WebGPU-only constraint: require `navigator.gpu`; no WebGL fallback.
- Unit tests cover success path (configure, clear pass, submit, dispose) and each failure stage (`plugin/src/webgpu/probe.test.ts`).
- Real interactive observation inside the deployed Exo shell was not performed (manual Exo access unavailable); runtime availability is reported by the probe UI.
- Resource limits, texture formats for maps and readback strategy are TBD.

## Dependencies (optional)
- Uses: Node graph (later), Browser WebGPU, `@webgpu/types`
- Used by: Editor UI, Exporter (later)

## Decisions (optional)
| Date | Decision | Why | Alternatives | Status |
|---|---|---|---|---|
| 2026-12-15 | WebGPU + WGSL for preview and map generation | User selected WebGPU only | WebGL2-first, WebGL2 fallback | active |
| 2026-12-15 | Injectable probe module + visible status panel | De-risks device/context availability and keeps failure paths testable without browser GPU | Inline navigator.gpu check only | active |
