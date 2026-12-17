import type { WorkspaceTextReader } from '../framework/nodeContract'

export type { ImageChannel, ResolvedImageSource } from '../framework/nodeContract'
export { joinWorkspacePath } from '../framework/nodeUtils'

export interface PreviewWorkspaceReader extends WorkspaceTextReader {
  readBinary(path: string): Promise<{ path: string; version: string; bytes: ArrayBuffer }>
}

export function imageMimeType(path: string): string | null {
  const clean = path.split(/[?#]/)[0].toLowerCase()
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg')) return 'image/jpeg'
  if (clean.endsWith('.png')) return 'image/png'
  if (clean.endsWith('.webp')) return 'image/webp'
  if (clean.endsWith('.bmp')) return 'image/bmp'
  return null
}
