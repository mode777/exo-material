import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_MAP_RGBA, PBR_MAPS } from '../graph/catalog'
import {
  WebGpuExportRenderer,
  createDefaultMapPixels,
  packAlignedRows,
} from './mapExporter'

function fakeGpu(adapter: unknown) {
  return {
    requestAdapter: vi.fn(async () => adapter),
  } as unknown as GPU
}

describe('WebGpuExportRenderer', () => {
  it('packs aligned readback rows into tightly packed RGBA pixels', () => {
    const width = 2
    const height = 2
    const aligned = 256
    const mapped = new Uint8Array(aligned * height)
    mapped.set([1, 2, 3, 4, 5, 6, 7, 8], 0)
    mapped.set([9, 10, 11, 12, 13, 14, 15, 16], aligned)
    const pixels = packAlignedRows(mapped, width, height, aligned)
    expect([...pixels]).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16])
  })

  it('fills unconnected map slots with shared default RGBA pixels at the requested resolution', () => {
    for (const map of PBR_MAPS) {
      const pixels = createDefaultMapPixels(map, 2)
      expect(pixels).toHaveLength(2 * 2 * 4)
      expect([...pixels.slice(0, 4)]).toEqual([...DEFAULT_MAP_RGBA[map]])
      expect([...pixels.slice(12, 16)]).toEqual([...DEFAULT_MAP_RGBA[map]])
    }
    expect([...createDefaultMapPixels('baseColor', 1)]).toEqual([255, 255, 255, 255])
    expect([...createDefaultMapPixels('normal', 1)]).toEqual([128, 128, 255, 255])
    expect([...createDefaultMapPixels('roughness', 1)]).toEqual([128, 128, 128, 255])
    expect([...createDefaultMapPixels('metalness', 1)]).toEqual([0, 0, 0, 255])
    expect([...createDefaultMapPixels('ao', 1)]).toEqual([255, 255, 255, 255])
    expect([...createDefaultMapPixels('height', 1)]).toEqual([128, 128, 128, 255])
  })

  it('fails with actionable setup errors', async () => {
    await expect(WebGpuExportRenderer.create({ gpu: null })).rejects.toThrow(
      /does not fall back to WebGL/,
    )
    await expect(WebGpuExportRenderer.create({ gpu: fakeGpu(null) })).rejects.toThrow(
      /No WebGPU adapter/,
    )
    const gpu = {
      requestAdapter: vi.fn(async () => {
        throw new Error('adapter boom')
      }),
    } as unknown as GPU
    await expect(WebGpuExportRenderer.create({ gpu })).rejects.toThrow(/adapter boom/)
  })
})
