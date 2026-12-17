# Proposal

## Why

The material editor currently renders its previews, validation, export, connection list, and WebGPU probe inside an inline `aside` in the editor frame, so the Exo shell cannot manage it as a native right side panel. The inline sidebar also exposes WebGPU diagnostics and connection controls that should not be part of this panel, uses a low-resolution sphere preview without lighting or orbit interaction, and does not match the native Exo shell panel workflow.

## What Changes

- Declare and register a native Exo right-side panel contribution (`secondary` location) served by a dedicated panel frame/page, separate from the material project editor frame.
- Move the existing sidebar content to the native panel: 2D map preview, PBR sphere preview, graph validation, export settings, and export action. Show/hide is controlled by Exo's native panel controls; no custom plugin toggle is added.
- Remove the connections view from the panel (connection management is handled by another feature) and remove the WebGPU probe/adapter information from the UI while keeping actionable WebGPU errors where previews or export fail.
- Link the panel to the active material editor so previews, validation, and export reflect the live unsaved project state, export settings edits update the editor project through its normal edit/dirty path, and the panel handles active-editor switches and the no-active-editor state.
- Raise the PBR sphere preview's generated map resolution to target the project's export resolution (`1k` → 1024, `2k` → 2048, `4k` → 4096), falling back to 1024 when the device cannot support the requested size and reporting an actionable error if 1024 is unsupported.
- Add pointer-drag orbit controls to the PBR sphere preview and light it with a bundled low-resolution Poly Haven HDRI asset (fetched from Poly Haven's public API during implementation and committed to the project; no runtime network fetch).
- Keep the 2D map preview at its current 256×256 preview target, keep the project schema v1 and export settings format unchanged, and add no manifest permissions or SDK changes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `material-editor`: Move the sidebar UI into a native Exo right-side panel frame, add live editor↔panel state synchronization, remove connections and WebGPU diagnostics from the panel, and add high-resolution, orbitable, HDRI-lit PBR sphere preview behavior.

## Impact

Affected code is limited to the plugin manifest and controller registration, Vite page entry/HTML for the panel frame, new panel entry/UI and editor↔panel bridge modules, the editor app layout, preview/export wiring for the panel, and PBR sphere plan/renderer/shader plus a bundled HDRI asset. `sdk/` stays unmodified, the manifest gains the panel contribution with the existing permissions (`workspace:read`, `workspace:write`, `workspace:files`, `events:subscribe`), and project/export file formats and metadata remain unchanged.
