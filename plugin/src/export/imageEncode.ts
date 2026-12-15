import type { ExportFormat } from '../graph/types'

function canvasBlobToArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  return blob.arrayBuffer()
}

export async function encodePixels(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  format: ExportFormat,
  jpgQuality: number,
): Promise<ArrayBuffer> {
  if (width <= 0 || height <= 0 || pixels.length !== width * height * 4) {
    throw new Error('Image pixels do not match the requested dimensions.')
  }
  const type = format === 'jpg' ? 'image/jpeg' : 'image/png'
  const quality = format === 'jpg' ? Math.min(1, Math.max(0, jpgQuality)) : undefined
  const imageData = new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, width, height)

  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Could not create a 2D canvas context for image encoding.')
    context.putImageData(imageData, 0, 0)
    const blob = await canvas.convertToBlob({ type, ...(quality === undefined ? {} : { quality }) })
    return canvasBlobToArrayBuffer(blob)
  }

  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Could not create a 2D canvas context for image encoding.')
    context.putImageData(imageData, 0, 0)
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => {
          if (result) resolve(result)
          else reject(new Error('Image encoding failed.'))
        },
        type,
        quality,
      )
    })
    return canvasBlobToArrayBuffer(blob)
  }

  throw new Error('Image encoding is not available in this environment.')
}
