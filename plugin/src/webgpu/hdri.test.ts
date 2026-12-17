import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import {
  decodeRadianceHdr,
  encodeHalfRgba,
  floatToHalf,
  loadBundledHdri,
  uploadRadianceHdr,
} from './hdri'

const globals = globalThis as unknown as Record<string, unknown>
globals.GPUTextureUsage = {
  COPY_SRC: 1,
  COPY_DST: 2,
  TEXTURE_BINDING: 4,
  STORAGE_BINDING: 8,
  RENDER_ATTACHMENT: 16,
}
globals.GPUBufferUsage = {
  MAP_READ: 1,
  MAP_WRITE: 2,
  COPY_SRC: 4,
  COPY_DST: 8,
  INDEX: 16,
  VERTEX: 32,
  UNIFORM: 64,
  STORAGE: 128,
}
globals.GPUMapMode = { READ: 1, WRITE: 2 }

const assetsRoot = fileURLToPath(new URL('../assets/hdri', import.meta.url))

function makeSyntheticHdr(): Uint8Array {
  // 2x2 flat RGBE pixels: red, green, blue, white-ish.
  const header = '#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 2 +X 2\n'
  const headerBytes = new TextEncoder().encode(header)
  const pixels = new Uint8Array([
    128, 0, 0, 129,
    0, 128, 0, 129,
    0, 0, 128, 129,
    128, 128, 128, 129,
  ])
  const result = new Uint8Array(headerBytes.length + pixels.length)
  result.set(headerBytes, 0)
  result.set(pixels, headerBytes.length)
  return result
}

describe('Radiance HDRI decoding', () => {
  it('decodes the bundled 1k HDRI asset', () => {
    const bytes = new Uint8Array(readFileSync(join(assetsRoot, 'kloppenheim_02_1k.hdr')))
    const decoded = decodeRadianceHdr(bytes)
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(decoded.width).toBe(1024)
    expect(decoded.height).toBe(512)
    expect(decoded.pixels.length).toBe(1024 * 512 * 4)
    expect(decoded.pixels.some((value) => value > 0)).toBe(true)
  })

  it('decodes a synthetic uncompressed fixture into linear RGB pixels', () => {
    const decoded = decodeRadianceHdr(makeSyntheticHdr())
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(decoded.width).toBe(2)
    expect(decoded.height).toBe(2)
    expect(decoded.pixels[0]).toBeCloseTo(1)
    expect(decoded.pixels[5]).toBeCloseTo(1)
    expect(decoded.pixels[10]).toBeCloseTo(1)
  })

  it('decodes new-style RLE scanlines', () => {
    const header = new TextEncoder().encode('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 1 +X 8\n')
    const scanline = new Uint8Array([
      2, 2, 0, 8,
      // four channels, each one run of 8 values
      128 + 8, 128,
      128 + 8, 0,
      128 + 8, 0,
      128 + 8, 129,
    ])
    const bytes = new Uint8Array(header.length + scanline.length)
    bytes.set(header, 0)
    bytes.set(scanline, header.length)
    const decoded = decodeRadianceHdr(bytes)
    expect(decoded.ok).toBe(true)
    if (!decoded.ok) return
    expect(decoded.pixels[0]).toBeCloseTo(1)
    expect(decoded.pixels[4 * 7]).toBeCloseTo(1)
  })

  it('returns actionable errors for missing or invalid HDRI data', () => {
    const invalid = decodeRadianceHdr(new TextEncoder().encode('not an hdr'))
    expect(invalid.ok).toBe(false)
    if (!invalid.ok) expect(invalid.error).toMatch(/Radiance RGBE/)
    const truncated = decodeRadianceHdr(
      new TextEncoder().encode('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 2 +X 2\n'),
    )
    expect(truncated.ok).toBe(false)
    if (!truncated.ok) expect(truncated.error).toMatch(/truncated|invalid/)
  })

  it('converts floats into float16 values', () => {
    expect(floatToHalf(0)).toBe(0)
    expect(floatToHalf(1)).toBe(0x3c00)
    expect(floatToHalf(-2)).toBe(0xc000)
    const half = encodeHalfRgba(new Float32Array([1, 0, 0, 1]))
    expect([...half]).toEqual([0x3c00, 0, 0, 0x3c00])
  })

  it('uploads decoded HDRI bytes to an rgba16float WebGPU texture', () => {
    const writeTexture = vi.fn()
    const device = {
      createTexture: vi.fn((descriptor: { format: string; size: number[] }) => ({
        descriptor,
        createView: vi.fn(() => ({})),
      })),
      queue: { writeTexture },
    } as unknown as GPUDevice
    const result = uploadRadianceHdr(device, makeSyntheticHdr())
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.width).toBe(2)
    expect(result.height).toBe(2)
    expect((device.createTexture as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0]).toMatchObject({
      format: 'rgba16float',
      size: [2, 2, 1],
    })
    expect(writeTexture).toHaveBeenCalledTimes(1)
  })

  it('loads bundled bytes and reports failed fetches with an actionable error', async () => {
    const loader = vi.fn(
      async () => new Response(makeSyntheticHdr().slice().buffer as ArrayBuffer),
    )
    const loaded = await loadBundledHdri(loader as unknown as typeof fetch)
    expect(loaded.length).toBeGreaterThan(0)

    const failing = vi.fn(async () => new Response('missing', { status: 404 }))
    await expect(loadBundledHdri(failing as unknown as typeof fetch)).rejects.toThrow(
      /Bundled HDRI asset could not be loaded.*HTTP 404.*does not fetch a remote environment map at runtime/,
    )
  })
})
