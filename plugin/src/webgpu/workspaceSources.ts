export type MaterialOutputPort =
  | 'diffuse'
  | 'normal'
  | 'roughness'
  | 'metalness'
  | 'ao'
  | 'height'

export type ImageChannel = 'r' | 'g' | 'b' | 'a'

export interface MaterialMapEntry {
  key: string
  normalized: string
  file: string
}

export interface MaterialMetadata {
  maps: MaterialMapEntry[]
}

export interface ResolvedImageSource {
  path: string
  channel?: ImageChannel
}

export interface PreviewWorkspaceReader {
  readText(path: string): Promise<{ path: string; version: string; text: string }>
  readBinary(path: string): Promise<{ path: string; version: string; bytes: ArrayBuffer }>
}

export type ParseMaterialMetadataResult =
  | { ok: true; metadata: MaterialMetadata }
  | { ok: false; error: string }

export type ResolveMaterialOutputResult =
  | { ok: true; source: ResolvedImageSource }
  | { ok: false; error: string }

const KEY_ALIASES: Record<string, string> = {
  diffuse: 'diffuse',
  diff: 'diffuse',
  color: 'diffuse',
  colour: 'diffuse',
  basecolor: 'diffuse',
  albedo: 'diffuse',
  normal: 'normal',
  normalgl: 'normal',
  norgl: 'normal',
  normalopengl: 'normal',
  arm: 'arm',
  orm: 'arm',
  aorm: 'arm',
  roughness: 'roughness',
  rough: 'roughness',
  rgh: 'roughness',
  metalness: 'metalness',
  metallic: 'metalness',
  metal: 'metalness',
  ao: 'ao',
  ambientocclusion: 'ao',
  occlusion: 'ao',
  displacement: 'height',
  height: 'height',
  disp: 'height',
  heightmap: 'height',
}

const ARM_CHANNELS: Partial<Record<MaterialOutputPort, ImageChannel>> = {
  ao: 'r',
  roughness: 'g',
  metalness: 'b',
}

function normalizeToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '')
}

export function normalizeMapKey(key: string): string {
  const token = normalizeToken(key)
  return KEY_ALIASES[token] ?? token
}

export function joinWorkspacePath(folder: string, file: string): string {
  const cleanFolder = folder.trim().replace(/\/+$/, '')
  const cleanFile = file.trim().replace(/^\/+/, '')
  if (!cleanFolder) return cleanFile
  if (!cleanFile) return cleanFolder
  return `${cleanFolder}/${cleanFile}`
}

export function parseMaterialMetadataText(text: string): ParseMaterialMetadataResult {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (error) {
    return {
      ok: false,
      error: `metadata.json is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: 'metadata.json must be a JSON object.' }
  }
  const selection = (raw as { selection?: unknown }).selection
  if (typeof selection !== 'object' || selection === null || Array.isArray(selection)) {
    return { ok: false, error: 'metadata.json has no selection object.' }
  }
  const mapsRaw = (selection as { maps?: unknown }).maps
  if (!Array.isArray(mapsRaw)) {
    return { ok: false, error: 'metadata.json has no selection.maps array.' }
  }
  const maps: MaterialMapEntry[] = []
  for (const item of mapsRaw) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) continue
    const entry = item as { key?: unknown; file?: unknown }
    if (typeof entry.key !== 'string' || typeof entry.file !== 'string') continue
    const key = entry.key.trim()
    const file = entry.file.trim()
    if (!key || !file) continue
    const normalized = normalizeMapKey(key)
    if (KEY_ALIASES[normalizeToken(key)]) {
      maps.push({ key, normalized, file })
    }
  }
  if (maps.length === 0) {
    return { ok: false, error: 'metadata.json selection.maps has no usable map entries.' }
  }
  return { ok: true, metadata: { maps } }
}

export function resolveMaterialOutput(
  metadata: MaterialMetadata,
  folder: string,
  outputPort: MaterialOutputPort,
): ResolveMaterialOutputResult {
  const cleanFolder = folder.trim()
  if (!cleanFolder) {
    return { ok: false, error: 'Material Input has an empty material folder path.' }
  }
  const direct = metadata.maps.find((entry) => entry.normalized === outputPort)
  if (direct) {
    return {
      ok: true,
      source: { path: joinWorkspacePath(cleanFolder, direct.file) },
    }
  }
  const armChannel = ARM_CHANNELS[outputPort]
  if (armChannel) {
    const arm = metadata.maps.find((entry) => entry.normalized === 'arm')
    if (arm) {
      return {
        ok: true,
        source: { path: joinWorkspacePath(cleanFolder, arm.file), channel: armChannel },
      }
    }
  }
  return {
    ok: false,
    error: `Material folder "${cleanFolder}" does not provide a ${outputPort} map.`,
  }
}

export function imageMimeType(path: string): string | null {
  const clean = path.split(/[?#]/)[0].toLowerCase()
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg'
  if (clean.endsWith('.png')) return 'image/png'
  if (clean.endsWith('.webp')) return 'image/webp'
  if (clean.endsWith('.bmp')) return 'image/bmp'
  return null
}

export function isMaterialOutputPort(value: string): value is MaterialOutputPort {
  return (
    value === 'diffuse' ||
    value === 'normal' ||
    value === 'roughness' ||
    value === 'metalness' ||
    value === 'ao' ||
    value === 'height'
  )
}
