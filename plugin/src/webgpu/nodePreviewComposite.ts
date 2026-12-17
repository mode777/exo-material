import { NODE_PREVIEW_SIZE } from './nodePreviewPlan'

export interface CompositeGrid {
  columns: number
  rows: number
}

export function compositeGrid(count: number): CompositeGrid {
  const safeCount = Math.max(1, Math.floor(count))
  const columns = Math.ceil(Math.sqrt(safeCount))
  const rows = Math.ceil(safeCount / columns)
  return { columns, rows }
}

export function composeNodePreviewImages(
  images: ReadonlyArray<Uint8Array | Uint8ClampedArray>,
  size = NODE_PREVIEW_SIZE,
): Uint8ClampedArray {
  const output = new Uint8ClampedArray(size * size * 4)
  if (images.length === 0) return output
  const { columns, rows } = compositeGrid(images.length)
  for (const [index, source] of images.entries()) {
    const column = index % columns
    const row = Math.floor(index / columns)
    const x0 = Math.floor((column * size) / columns)
    const x1 = Math.floor(((column + 1) * size) / columns)
    const y0 = Math.floor((row * size) / rows)
    const y1 = Math.floor(((row + 1) * size) / rows)
    const cellWidth = x1 - x0
    const cellHeight = y1 - y0
    if (cellWidth <= 0 || cellHeight <= 0) continue
    for (let y = y0; y < y1; y += 1) {
      const sourceY = Math.min(size - 1, Math.floor(((y - y0) * size) / cellHeight))
      for (let x = x0; x < x1; x += 1) {
        const sourceX = Math.min(size - 1, Math.floor(((x - x0) * size) / cellWidth))
        const sourceOffset = (sourceY * size + sourceX) * 4
        const targetOffset = (y * size + x) * 4
        output[targetOffset] = source[sourceOffset] ?? 0
        output[targetOffset + 1] = source[sourceOffset + 1] ?? 0
        output[targetOffset + 2] = source[sourceOffset + 2] ?? 0
        output[targetOffset + 3] = source[sourceOffset + 3] ?? 0
      }
    }
  }
  return output
}
