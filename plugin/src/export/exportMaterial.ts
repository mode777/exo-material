import { getOutputSlotsForProject } from '../framework/outputNode'
import type { PbrMap } from '../graph/catalog'
import type { MaterialProject, ExportFormat } from '../graph/types'
import { validateProject } from '../graph/validate'
import type { PreviewWorkspaceReader } from '../webgpu/workspaceSources'
import {
  EXPORT_RESOLUTION_PIXELS,
  getExportFolderPath,
  getMapExportPath,
} from './exportPaths'
import { buildMaterialMetadata, type MetadataMapInput } from './metadata'

export interface ExportWorkspaceWriter {
  ensureDirectory(path: string): Promise<void>
  writeFile(path: string, content: ArrayBuffer | Uint8Array): Promise<{ path: string; version: string }>
}

export type MapPixelRenderResult =
  | { ok: true; width: number; height: number; pixels: Uint8ClampedArray }
  | { ok: false; error: string }

export interface MapPixelRenderer {
  renderMapPixels(
    project: MaterialProject,
    map: PbrMap,
    resolution: number,
    workspace: PreviewWorkspaceReader | null,
  ): Promise<MapPixelRenderResult>
}

export interface ExportFileResult {
  map: PbrMap
  mapLabel: string
  path: string
  width: number
  height: number
  format: ExportFormat
  bytes: number
}

export type ExportMaterialResult =
  | { ok: true; folder: string; files: ExportFileResult[]; metadataPath: string }
  | { ok: false; error: string }

export interface ExportMaterialOptions {
  project: MaterialProject
  projectPath: string
  workspace: PreviewWorkspaceReader
  writer: ExportWorkspaceWriter
  renderer: MapPixelRenderer
  encodeImage: (
    pixels: Uint8ClampedArray,
    width: number,
    height: number,
    format: ExportFormat,
    jpgQuality: number,
  ) => Promise<ArrayBuffer>
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export async function exportMaterialProject(
  options: ExportMaterialOptions,
): Promise<ExportMaterialResult> {
  const { project, projectPath, workspace, writer, renderer, encodeImage } = options
  const validationErrors = validateProject(project).filter((issue) => issue.severity === 'error')
  if (validationErrors.length > 0) {
    return {
      ok: false,
      error: `Export blocked: ${validationErrors[0].message}`,
    }
  }

  const { resolution, format, jpgQuality } = project.exportSettings
  const size = EXPORT_RESOLUTION_PIXELS[resolution]
  const folder = getExportFolderPath(projectPath)

  try {
    await writer.ensureDirectory(folder)
  } catch (error) {
    return { ok: false, error: `Could not create export folder "${folder}": ${errorMessage(error)}` }
  }

  const files: ExportFileResult[] = []
  const metadataMaps: MetadataMapInput[] = []
  for (const slot of getOutputSlotsForProject(project)) {
    const map = slot.id
    const mapLabel = slot.label
    let rendered: MapPixelRenderResult
    try {
      rendered = await renderer.renderMapPixels(project, map, size, workspace)
    } catch (error) {
      return {
        ok: false,
        error: `Could not render ${mapLabel}: ${errorMessage(error)}`,
      }
    }
    if (!rendered.ok) {
      return {
        ok: false,
        error: `Could not render ${mapLabel}: ${rendered.error}`,
      }
    }

    let encoded: ArrayBuffer
    try {
      encoded = await encodeImage(
        rendered.pixels,
        rendered.width,
        rendered.height,
        format,
        jpgQuality,
      )
    } catch (error) {
      return {
        ok: false,
        error: `Could not encode ${mapLabel} as ${format.toUpperCase()}: ${errorMessage(error)}`,
      }
    }

    const path = getMapExportPath(projectPath, map, resolution, format)
    try {
      await writer.writeFile(path, new Uint8Array(encoded))
    } catch (error) {
      return { ok: false, error: `Could not write "${path}": ${errorMessage(error)}` }
    }
    files.push({
      map,
      mapLabel,
      path,
      width: rendered.width,
      height: rendered.height,
      format,
      bytes: encoded.byteLength,
    })
    metadataMaps.push({ map, path, bytes: new Uint8Array(encoded) })
  }

  const metadata = buildMaterialMetadata({
    projectPath,
    resolution,
    format,
    maps: metadataMaps,
  })
  const metadataPath = `${folder.replace(/\/+$/, '')}/metadata.json`
  try {
    await writer.writeFile(
      metadataPath,
      new TextEncoder().encode(`${JSON.stringify(metadata, null, 2)}\n`),
    )
  } catch (error) {
    return { ok: false, error: `Could not write "${metadataPath}": ${errorMessage(error)}` }
  }

  return { ok: true, folder, files, metadataPath }
}
