import { describe, expect, it } from 'vitest'
import { NODE_PREVIEW_SIZE } from './nodePreviewPlan'
import { compositeGrid, composeNodePreviewImages } from './nodePreviewComposite'

function solidImage(r: number, g: number, b: number, size = NODE_PREVIEW_SIZE): Uint8Array {
  const pixels = new Uint8Array(size * size * 4)
  for (let index = 0; index < size * size; index += 1) {
    pixels[index * 4] = r
    pixels[index * 4 + 1] = g
    pixels[index * 4 + 2] = b
    pixels[index * 4 + 3] = 255
  }
  return pixels
}

function pixelAt(pixels: Uint8ClampedArray, x: number, y: number, size = NODE_PREVIEW_SIZE) {
  const offset = (y * size + x) * 4
  return [...pixels.slice(offset, offset + 4)]
}

describe('node preview composite helpers', () => {
  it('uses a reading-order grid sized for the output count', () => {
    expect(compositeGrid(1)).toEqual({ columns: 1, rows: 1 })
    expect(compositeGrid(4)).toEqual({ columns: 2, rows: 2 })
    expect(compositeGrid(6)).toEqual({ columns: 3, rows: 2 })
  })

  it('keeps a single output as the full 128x128 image', () => {
    const source = solidImage(10, 20, 30)
    const composite = composeNodePreviewImages([source])
    expect(composite).toHaveLength(NODE_PREVIEW_SIZE * NODE_PREVIEW_SIZE * 4)
    expect(pixelAt(composite, 0, 0)).toEqual([10, 20, 30, 255])
    expect(pixelAt(composite, 127, 127)).toEqual([10, 20, 30, 255])
  })

  it('places four outputs in a 2x2 grid in port order', () => {
    const images = [
      solidImage(255, 0, 0),
      solidImage(0, 255, 0),
      solidImage(0, 0, 255),
      solidImage(255, 255, 0),
    ]
    const composite = composeNodePreviewImages(images)
    expect(pixelAt(composite, 32, 32)).toEqual([255, 0, 0, 255])
    expect(pixelAt(composite, 96, 32)).toEqual([0, 255, 0, 255])
    expect(pixelAt(composite, 32, 96)).toEqual([0, 0, 255, 255])
    expect(pixelAt(composite, 96, 96)).toEqual([255, 255, 0, 255])
  })

  it('places six outputs in a 3x2 grid in port order', () => {
    const images = [
      solidImage(255, 0, 0),
      solidImage(0, 255, 0),
      solidImage(0, 0, 255),
      solidImage(255, 255, 0),
      solidImage(255, 0, 255),
      solidImage(0, 255, 255),
    ]
    const composite = composeNodePreviewImages(images)
    expect(pixelAt(composite, 20, 32)).toEqual([255, 0, 0, 255])
    expect(pixelAt(composite, 64, 32)).toEqual([0, 255, 0, 255])
    expect(pixelAt(composite, 105, 32)).toEqual([0, 0, 255, 255])
    expect(pixelAt(composite, 20, 96)).toEqual([255, 255, 0, 255])
    expect(pixelAt(composite, 64, 96)).toEqual([255, 0, 255, 255])
    expect(pixelAt(composite, 105, 96)).toEqual([0, 255, 255, 255])
  })
})
