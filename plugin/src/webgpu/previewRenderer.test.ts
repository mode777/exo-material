import { describe, expect, it, vi } from 'vitest'
import { WebGpuPreviewRenderer } from './previewRenderer'

function fakeCanvas(): HTMLCanvasElement {
  return {
    width: 0,
    height: 0,
    getContext: vi.fn(() => null),
  } as unknown as HTMLCanvasElement
}

describe('WebGpuPreviewRenderer device setup', () => {
  it('fails with an actionable message when WebGPU is unavailable', async () => {
    await expect(WebGpuPreviewRenderer.create(fakeCanvas(), { gpu: null })).rejects.toThrow(
      /does not fall back to WebGL/,
    )
  })

  it('fails when no adapter is available', async () => {
    const gpu = {
      requestAdapter: vi.fn(async () => null),
      getPreferredCanvasFormat: vi.fn(() => 'bgra8unorm'),
    } as unknown as GPU
    await expect(WebGpuPreviewRenderer.create(fakeCanvas(), { gpu })).rejects.toThrow(
      /No WebGPU adapter/,
    )
  })

  it('fails when adapter request rejects', async () => {
    const gpu = {
      requestAdapter: vi.fn(async () => {
        throw new Error('adapter boom')
      }),
      getPreferredCanvasFormat: vi.fn(() => 'bgra8unorm'),
    } as unknown as GPU
    await expect(WebGpuPreviewRenderer.create(fakeCanvas(), { gpu })).rejects.toThrow(
      /adapter boom/,
    )
  })
})
