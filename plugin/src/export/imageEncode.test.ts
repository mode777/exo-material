import { afterEach, describe, expect, it, vi } from 'vitest'
import { encodePixels } from './imageEncode'

class FakeImageData {
  readonly data: Uint8ClampedArray
  readonly width: number
  readonly height: number
  constructor(data: Uint8ClampedArray, width: number, height: number) {
    this.data = data
    this.width = width
    this.height = height
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('encodePixels', () => {
  it('encodes pixels with OffscreenCanvas when available', async () => {
    const putImageData = vi.fn()
    const convertToBlob = vi.fn(async (options: { type: string; quality?: number }) => {
      expect(options).toEqual({ type: 'image/jpeg', quality: 0.75 })
      return new Blob([new Uint8Array([1, 2, 3, 4])], { type: options.type })
    })
    class FakeOffscreenCanvas {
      constructor(
        readonly width: number,
        readonly height: number,
      ) {}
      getContext() {
        return { putImageData }
      }
      convertToBlob(options: { type: string; quality?: number }) {
        return convertToBlob(options)
      }
    }
    vi.stubGlobal('ImageData', FakeImageData)
    vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas)
    const pixels = new Uint8ClampedArray(4)
    const result = await encodePixels(pixels, 1, 1, 'jpg', 0.75)
    expect(new Uint8Array(result)).toEqual(new Uint8Array([1, 2, 3, 4]))
    expect(putImageData).toHaveBeenCalledWith(expect.any(FakeImageData), 0, 0)
  })

  it('uses PNG type and no quality for png', async () => {
    const convertToBlob = vi.fn(async (options: { type: string }) => {
      expect(options).toEqual({ type: 'image/png' })
      return new Blob([new Uint8Array([9])])
    })
    class FakeOffscreenCanvas {
      constructor(
        readonly width: number,
        readonly height: number,
      ) {}
      getContext() {
        return { putImageData: vi.fn() }
      }
      convertToBlob(options: { type: string }) {
        return convertToBlob(options)
      }
    }
    vi.stubGlobal('ImageData', FakeImageData)
    vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas)
    const result = await encodePixels(new Uint8ClampedArray(4), 1, 1, 'png', 0.5)
    expect(new Uint8Array(result)).toEqual(new Uint8Array([9]))
  })

  it('rejects invalid dimensions and missing canvas APIs', async () => {
    vi.stubGlobal('ImageData', FakeImageData)
    await expect(encodePixels(new Uint8ClampedArray(4), 2, 2, 'png', 0.9)).rejects.toThrow(
      /do not match/,
    )
    await expect(encodePixels(new Uint8ClampedArray(4), 1, 1, 'png', 0.9)).rejects.toThrow(
      /not available/,
    )
  })
})
