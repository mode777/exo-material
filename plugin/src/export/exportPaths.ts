import type { PbrMap } from '../graph/catalog'
import type { ExportFormat, ExportResolution } from '../graph/types'

export const EXPORT_RESOLUTION_PIXELS: Record<ExportResolution, number> = {
  '1k': 1024,
  '2k': 2048,
  '4k': 4096,
}

const MAP_SUFFIXES: Record<PbrMap, string> = {
  baseColor: 'diff',
  normal: 'nor_gl',
  roughness: 'rough',
  metalness: 'metal',
  ao: 'ao',
  height: 'disp',
}

function splitWorkspacePath(path: string): { directory: string; fileName: string } {
  const clean = path.replace(/\\/g, '/').replace(/\/+$/, '')
  const index = clean.lastIndexOf('/')
  if (index < 0) return { directory: '', fileName: clean }
  const directory = index === 0 ? '/' : clean.slice(0, index)
  return { directory, fileName: clean.slice(index + 1) }
}

export function getExportBaseName(projectPath: string): string {
  const { fileName } = splitWorkspacePath(projectPath)
  const stripped = fileName.replace(/\.material\.json$/i, '')
  return stripped || 'material'
}

export function getExportFolderPath(projectPath: string): string {
  const { directory } = splitWorkspacePath(projectPath)
  const base = getExportBaseName(projectPath)
  if (directory === '') return base
  if (directory === '/') return `/${base}`
  return `${directory}/${base}`
}

export function getMapExportSuffix(map: PbrMap): string {
  return MAP_SUFFIXES[map]
}

export function getMapExportFileName(
  baseName: string,
  map: PbrMap,
  resolution: ExportResolution,
  format: ExportFormat,
): string {
  return `${baseName}_${MAP_SUFFIXES[map]}_${resolution}.${format}`
}

export function getMapExportPath(
  projectPath: string,
  map: PbrMap,
  resolution: ExportResolution,
  format: ExportFormat,
): string {
  return `${getExportFolderPath(projectPath)}/${getMapExportFileName(
    getExportBaseName(projectPath),
    map,
    resolution,
    format,
  )}`
}
