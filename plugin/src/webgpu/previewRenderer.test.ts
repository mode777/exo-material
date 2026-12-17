import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MaterialProject } from '../graph/types'
import { WebGpuPreviewRenderer } from './previewRenderer'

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

afterEach(() => {
  vi.unstubAllGlobals()
})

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

  it('renders a default-only plan for an unconnected optional map key', async () => {
    vi.stubGlobal('GPUTextureUsage', {
      TEXTURE_BINDING: 1,
      COPY_DST: 2,
      RENDER_ATTACHMENT: 4,
    })
    const writeTexture = vi.fn()
    const submit = vi.fn()
    const createBindGroup = vi.fn((descriptor: unknown) => descriptor)
    const pipeline = { getBindGroupLayout: vi.fn(() => ({})) }
    const device = {
      createBuffer: vi.fn((descriptor: unknown) => ({ descriptor, destroy: vi.fn() })),
      createSampler: vi.fn(() => ({})),
      createTexture: vi.fn(() => ({
        createView: vi.fn(() => ({})),
        destroy: vi.fn(),
      })),
      queue: { writeTexture, submit },
      createShaderModule: vi.fn(() => ({})),
      createRenderPipelineAsync: vi.fn(async () => pipeline),
      createCommandEncoder: vi.fn(() => ({
        beginRenderPass: vi.fn(() => ({
          setPipeline: vi.fn(),
          setBindGroup: vi.fn(),
          draw: vi.fn(),
          end: vi.fn(),
        })),
        finish: vi.fn(() => ({})),
      })),
      createBindGroup,
    }
    const context = {
      configure: vi.fn(),
      unconfigure: vi.fn(),
      getCurrentTexture: vi.fn(() => ({ createView: vi.fn(() => ({})) })),
    }
    const canvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => context),
    } as unknown as HTMLCanvasElement
    const gpu = {
      requestAdapter: vi.fn(async () => ({
        requestDevice: vi.fn(async () => device),
      })),
      getPreferredCanvasFormat: vi.fn(() => 'bgra8unorm'),
    } as unknown as GPU

    const renderer = await WebGpuPreviewRenderer.create(canvas, { gpu })
    const project: MaterialProject = {
      schemaVersion: 1,
      nodes: [
        { id: 'mat', type: 'material', x: 0, y: 0, params: { folder: '/rocks' } },
        { id: 'out', type: 'material-output', x: 300, y: 0, params: {} },
      ],
      connections: [
        {
          id: 'c1',
          from: { nodeId: 'mat', portId: 'diffuse' },
          to: { nodeId: 'out', portId: 'baseColor' },
        },
      ],
      exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
    }

    await expect(renderer.renderProject(project, 'roughness')).resolves.toEqual({ ok: true })
    const solidPixels = writeTexture.mock.calls.map((call) => [...(call[1] as Uint8Array)])
    expect(solidPixels).toContainEqual([128, 128, 128, 255])
    expect(createBindGroup).toHaveBeenCalledTimes(1)
    expect(submit).toHaveBeenCalledTimes(1)
    renderer.dispose()
  })
})
