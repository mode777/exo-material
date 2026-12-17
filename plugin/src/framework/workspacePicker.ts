import type { WorkspaceFilePicker } from './nodeContract'
import { errorMessageOf } from './nodeUtils'

export type {
  WorkspaceFilePicker,
  WorkspaceTextReader,
  WorkspaceFilePickerOptions,
} from './nodeContract'

const DEFAULT_HINT = 'You can still enter the value manually.'

function pickerErrorCodeOf(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('code' in error)) return null
  const code = (error as { code?: unknown }).code
  return typeof code === 'string' ? code : null
}

export function mapWorkspacePickerError(
  error: unknown,
  manualEntryHint: string = DEFAULT_HINT,
): string {
  const code = pickerErrorCodeOf(error)
  switch (code) {
    case 'unsupported-message':
      return `This Exo shell does not support the workspace file picker. ${manualEntryHint}`
    case 'permission-denied':
      return `The plugin does not have permission to use the workspace file picker. ${manualEntryHint}`
    case 'rate-limited':
      return `A workspace file picker request is already pending. Wait for it to finish. ${manualEntryHint}`
    case 'closed':
      return `The editor was closed before the workspace file picker could respond. ${manualEntryHint}`
    default: {
      const message = errorMessageOf(error)
      const detail = message ? `: ${message}` : ''
      return `Could not open the workspace file picker${detail}. ${manualEntryHint}`
    }
  }
}

export type PickWorkspaceFileResult =
  | { status: 'selected'; path: string }
  | { status: 'cancelled' }
  | { status: 'error'; error: string }

export async function pickWorkspaceFile(
  requestFiles: WorkspaceFilePicker | undefined,
  manualEntryHint: string = DEFAULT_HINT,
): Promise<PickWorkspaceFileResult> {
  if (!requestFiles) {
    return {
      status: 'error',
      error: `Workspace file selection is not available in this Exo shell. ${manualEntryHint}`,
    }
  }

  let selectedPaths: string[]
  try {
    selectedPaths = await requestFiles({ multiple: false })
  } catch (error) {
    return { status: 'error', error: mapWorkspacePickerError(error, manualEntryHint) }
  }

  const selectedPath = selectedPaths[0]
  if (!selectedPath) return { status: 'cancelled' }
  return { status: 'selected', path: selectedPath }
}
