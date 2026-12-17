import type { ParamValues } from '../graph/types'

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
