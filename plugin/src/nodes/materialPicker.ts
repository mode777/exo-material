import type {
  WorkspaceFilePicker,
  WorkspaceFilePickerOptions,
} from '../framework/nodeContract'
import { errorMessageOf } from '../framework/nodeUtils'
import { pickWorkspaceFile } from '../framework/workspacePicker'
import { parseMaterialMetadataText } from './materialMetadata'

export type PickMaterialFolderResult =
  | { status: 'selected'; folder: string }
  | { status: 'cancelled' }
  | { status: 'error'; error: string }

export type MaterialFilePickerOptions = WorkspaceFilePickerOptions
export type MaterialFilePicker = WorkspaceFilePicker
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

export async function pickMaterialFolder(
  requestFiles: MaterialFilePicker | undefined,
  readText: MaterialTextReader,
): Promise<PickMaterialFolderResult> {
  const picked = await pickWorkspaceFile(requestFiles, MANUAL_ENTRY_HINT)
  if (picked.status !== 'selected') return picked
  const selectedPath = picked.path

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

