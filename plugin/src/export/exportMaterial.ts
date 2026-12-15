import {
  PBR_MAPS,
  PBR_MAP_LABELS,
  type PbrMap,
} from '../graph/catalog'
import type { MaterialProject, ExportFormat } from '../graph/types'
import { validateProject } from '../graph/validate'
import { getPreviewMapOutputs } from '../webgpu/graphPlan'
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
    outputNodeId: string,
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

  const mapOutputs = getPreviewMapOutputs(project)
  const byMap = new Map(mapOutputs.map((option) => [option.map, option]))
  const selectedMaps = PBR_MAPS.flatMap((map) => {
    const option = byMap.get(map)
    return option ? [option] : []
  })
  if (selectedMaps.length === 0) {
    return { ok: false, error: 'Export blocked: Graph has no Map Output node.' }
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
  for (const option of selectedMaps) {
    let rendered: MapPixelRenderResult
    try {
      rendered = await renderer.renderMapPixels(project, option.nodeId, size, workspace)
    } catch (error) {
      return {
        ok: false,
        error: `Could not render ${PBR_MAP_LABELS[option.map]}: ${errorMessage(error)}`,
      }
    }
    if (!rendered.ok) {
      return {
        ok: false,
        error: `Could not render ${PBR_MAP_LABELS[option.map]}: ${rendered.error}`,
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
        error: `Could not encode ${PBR_MAP_LABELS[option.map]} as ${format.toUpperCase()}: ${errorMessage(error)}`,
      }
    }

    const path = getMapExportPath(projectPath, option.map, resolution, format)
    try {
      await writer.writeFile(path, new Uint8Array(encoded))
    } catch (error) {
      return { ok: false, error: `Could not write "${path}": ${errorMessage(error)}` }
    }
    files.push({
      map: option.map,
      mapLabel: PBR_MAP_LABELS[option.map],
      path,
      width: rendered.width,
      height: rendered.height,
      format,
      bytes: encoded.byteLength,
    })
    metadataMaps.push({ map: option.map, path, bytes: new Uint8Array(encoded) })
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
