import { MATERIAL_PORT_KIND } from '../graph/types'
import type {
  NodeDefinition,
  ParamValues,
  PortDefinition,
  PortKind,
} from '../graph/types'

const PORT_KINDS: ReadonlySet<string> = new Set([
  'color',
  'gray',
  'normal',
  MATERIAL_PORT_KIND,
])

function isPortKind(value: unknown): value is PortKind {
  return typeof value === 'string' && PORT_KINDS.has(value)
}

export function resolvePortKind(
  port: PortDefinition,
  params: ParamValues = {},
  definition?: NodeDefinition,
): PortKind | 'any' {
  if (port.kind !== 'any') return port.kind
  if (!port.kindFromParam) return 'any'
  const param = definition?.params.find((candidate) => candidate.key === port.kindFromParam)
  if (definition && (!param || param.type !== 'select')) return 'any'
  const allowed =
    param?.type === 'select' ? new Set(param.options.map((option) => option.value)) : null
  const value = params[port.kindFromParam]
  if (isPortKind(value) && (!allowed || allowed.has(value))) return value
  if (
    param?.type === 'select' &&
    isPortKind(param.defaultValue) &&
    (!allowed || allowed.has(param.defaultValue))
  ) {
    return param.defaultValue
  }
  return 'any'
}

export function numberParam(params: ParamValues, key: string, fallback: number): number {
  const value = params[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

export function stringParam(params: ParamValues, key: string, fallback: string): string {
  const value = params[key]
  return typeof value === 'string' ? value : fallback
}

export function parseHexColor(
  value: string,
  fallback: [number, number, number],
): [number, number, number] {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value)
  if (!match) return fallback
  return [
    parseInt(match[1], 16) / 255,
    parseInt(match[2], 16) / 255,
    parseInt(match[3], 16) / 255,
  ]
}

export function errorMessageOf(error: unknown): string {
  if (error instanceof Error) return error.message
  if (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof (error as { message?: unknown }).message === 'string'
  ) {
    return (error as { message: string }).message
  }
  return String(error)
}

export function joinWorkspacePath(folder: string, file: string): string {
  const cleanFolder = folder.trim().replace(/\/+$/, '')
  const cleanFile = file.trim().replace(/^\/+/, '')
  if (!cleanFolder) return cleanFile
  if (!cleanFile) return cleanFolder
  return `${cleanFolder}/${cleanFile}`
}
