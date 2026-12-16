import { parseMaterialMetadataText } from './webgpu/workspaceSources'

export type PickMaterialFolderResult =
  | { status: 'selected'; folder: string }
  | { status: 'cancelled' }
  | { status: 'error'; error: string }

export interface MaterialFilePickerOptions {
  multiple?: boolean
}

export type MaterialFilePicker = (options?: MaterialFilePickerOptions) => Promise<string[]>

export type MaterialTextReader = (
  path: string,
) => Promise<{ path: string; version: string; text: string }>

const MANUAL_ENTRY_HINT = 'You can still enter the Material folder manually.'

export function deriveMaterialFolder(metadataPath: string): string | null {
  if (!metadataPath.startsWith('/')) return null
  const segments = metadataPath.split('/')
  if (segments.pop() !== 'metadata.json') return null
  const folder = segments.join('/').replace(/\/+$/, '')
  return folder || '/'
}

function errorMessageOf(error: unknown): string {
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

function pickerErrorCodeOf(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) return null
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' ? code : null
}

function pickerErrorMessage(error: unknown): string {
  const code = pickerErrorCodeOf(error)
  switch (code) {
    case 'unsupported-message':
      return `This Exo shell does not support the workspace file picker. ${MANUAL_ENTRY_HINT}`
    case 'permission-denied':
      return `The plugin does not have permission to use the workspace file picker. ${MANUAL_ENTRY_HINT}`
    case 'rate-limited':
      return `A workspace file picker request is already pending. Wait for it to finish. ${MANUAL_ENTRY_HINT}`
    case 'closed':
      return `The editor was closed before the workspace file picker could respond. ${MANUAL_ENTRY_HINT}`
    default: {
      const message = errorMessageOf(error)
      const detail = message ? `: ${message}` : ''
      return `Could not open the workspace file picker${detail}. ${MANUAL_ENTRY_HINT}`
    }
  }
}

export async function pickMaterialFolder(
  requestFiles: MaterialFilePicker | undefined,
  readText: MaterialTextReader,
): Promise<PickMaterialFolderResult> {
  if (!requestFiles) {
    return {
      status: 'error',
      error: `Workspace file selection is not available in this Exo shell. ${MANUAL_ENTRY_HINT}`,
    }
  }

  let selectedPaths: string[]
  try {
    selectedPaths = await requestFiles({ multiple: false })
  } catch (error) {
    return { status: 'error', error: pickerErrorMessage(error) }
  }

  const selectedPath = selectedPaths[0]
  if (!selectedPath) return { status: 'cancelled' }

  const folder = deriveMaterialFolder(selectedPath)
  if (folder === null) {
    return {
      status: 'error',
      error: `Select a metadata.json file inside a material folder (you selected "${selectedPath}"). ${MANUAL_ENTRY_HINT}`,
    }
  }

  let text: string
  try {
    const file = await readText(selectedPath)
    text = file.text
  } catch (error) {
    return {
      status: 'error',
      error: `Could not read ${selectedPath}: ${errorMessageOf(error)}. Check that the file still exists and is readable, or enter the Material folder manually.`,
    }
  }

  const parsed = parseMaterialMetadataText(text)
  if (!parsed.ok) {
    return { status: 'error', error: parsed.error }
  }

  return { status: 'selected', folder }
}
