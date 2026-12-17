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

function makeProject(resolution: '1k' | '2k' | '4k' = '2k'): MaterialProject {
  return {
    schemaVersion: 1,
    nodes: [
      { id: 'grad', type: 'gradient', x: 0, y: 0, params: { angle: 0, scale: 1 } },
      {
        id: 'ramp',
        type: 'color-ramp',
        x: 150,
        y: 0,
        params: { low: '#000000', high: '#ffffff', midpoint: 0.5 },
      },
      { id: 'out', type: 'material-output', x: 300, y: 0, params: {} },
    ],
    connections: [
      { id: 'c1', from: { nodeId: 'grad', portId: 'out' }, to: { nodeId: 'ramp', portId: 'in' } },
      { id: 'c2', from: { nodeId: 'ramp', portId: 'out' }, to: { nodeId: 'out', portId: 'baseColor' } },
    ],
    exportSettings: { resolution, format: 'jpg', jpgQuality: 0.9 },
  }
}

function makeSyntheticHdr(): Uint8Array {
  const header = new TextEncoder().encode(
    '#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 2 +X 2\n',
  )
  const pixels = new Uint8Array([
    128, 0, 0, 129,
    0, 128, 0, 129,
    0, 0, 128, 129,
    128, 128, 128, 129,
  ])
  const result = new Uint8Array(header.length + pixels.length)
  result.set(header, 0)
  result.set(pixels, header.length)
  return result
}

function fakeRendererEnv(options: {
  maxTextureDimension2D?: number
  loadHdri?: () => Promise<Uint8Array>
} = {}) {
  const createdTextures: Array<{ size: number[]; format: string; usage: number }> = []
  const bindGroups: Array<{ entries: Array<{ binding: number; resource: unknown }> }> = []
  const writeBufferCalls: Array<{ buffer: unknown; data: unknown }> = []
  const queue = {
    writeTexture: vi.fn(),
    writeBuffer: vi.fn((buffer: unknown, _offset: number, data: unknown) => {
      writeBufferCalls.push({ buffer, data })
    }),
    submit: vi.fn(),
  }
  const pipeline = { getBindGroupLayout: vi.fn(() => ({})) }
  const pass = {
    setPipeline: vi.fn(),
    setBindGroup: vi.fn(),
    draw: vi.fn(),
    end: vi.fn(),
  }
  const encoder = {
    beginRenderPass: vi.fn(() => pass),
    finish: vi.fn(() => 'commands'),
  }
  const device = {
    limits: { maxTextureDimension2D: options.maxTextureDimension2D ?? 4096 },
    queue,
    createBuffer: vi.fn((descriptor: unknown) => ({ descriptor, destroy: vi.fn() })),
    createSampler: vi.fn(() => ({})),
    createTexture: vi.fn((descriptor: { size: number[]; format: string; usage: number }) => {
      createdTextures.push(descriptor)
      return {
        descriptor,
        createView: vi.fn(() => ({ viewOf: descriptor })),
        destroy: vi.fn(),
      }
    }),
    createShaderModule: vi.fn(() => ({})),
    createRenderPipelineAsync: vi.fn(async () => pipeline),
    createBindGroup: vi.fn((descriptor: { entries: Array<{ binding: number; resource: unknown }> }) => {
      bindGroups.push(descriptor)
      return {}
    }),
    createCommandEncoder: vi.fn(() => encoder),
    destroy: vi.fn(),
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
  const adapter = { requestDevice: vi.fn(async () => device) }
  const gpu = {
    requestAdapter: vi.fn(async () => adapter),
    getPreferredCanvasFormat: vi.fn(() => 'bgra8unorm'),
  } as unknown as GPU
  const loadHdri = vi.fn(options.loadHdri ?? (async () => makeSyntheticHdr()))
  return { gpu, canvas, device, context, createdTextures, bindGroups, writeBufferCalls, loadHdri }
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

describe('WebGpuPreviewRenderer PBR sphere resolution and lighting', () => {
  it('renders the sphere maps at the project export resolution (2k target)', async () => {
    const env = fakeRendererEnv({ maxTextureDimension2D: 4096 })
    const renderer = await WebGpuPreviewRenderer.create(env.canvas, {
      gpu: env.gpu,
      loadHdri: env.loadHdri,
    })
    const result = await renderer.renderSphere(makeProject('2k'), null)
    expect(result).toEqual({ ok: true })
    expect(
      env.createdTextures.some(
        (texture) =>
          texture.format === 'rgba8unorm' &&
          texture.size[0] === 2048 &&
          texture.size[1] === 2048,
      ),
    ).toBe(true)
    expect(env.canvas.width).toBe(2048)
    expect(env.canvas.height).toBe(2048)
    expect(
      env.createdTextures.some((texture) => texture.format === 'rgba16float'),
    ).toBe(true)
    const sphereBindGroup = env.bindGroups.find((group) => group.entries.length === 8)
    expect(sphereBindGroup?.entries.map((entry) => entry.binding)).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
    renderer.dispose()
  })

  it('falls back to 1024 when 4k exceeds the device texture limit', async () => {
    const env = fakeRendererEnv({ maxTextureDimension2D: 2048 })
    const renderer = await WebGpuPreviewRenderer.create(env.canvas, {
      gpu: env.gpu,
      loadHdri: env.loadHdri,
    })
    const result = await renderer.renderSphere(makeProject('4k'), null)
    expect(result).toEqual({ ok: true })
    expect(
      env.createdTextures.some(
        (texture) =>
          texture.format === 'rgba8unorm' &&
          texture.size[0] === 1024 &&
          texture.size[1] === 1024,
      ),
    ).toBe(true)
    expect(
      env.createdTextures.some(
        (texture) => texture.format === 'rgba8unorm' && texture.size[0] === 4096,
      ),
    ).toBe(false)
    expect(env.canvas.width).toBe(1024)
    renderer.dispose()
  })

  it('returns an actionable error when 1024 is unsupported', async () => {
    const env = fakeRendererEnv({ maxTextureDimension2D: 512 })
    const renderer = await WebGpuPreviewRenderer.create(env.canvas, {
      gpu: env.gpu,
      loadHdri: env.loadHdri,
    })
    const result = await renderer.renderSphere(makeProject('1k'), null)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toMatch(/1024x1024/)
    expect(result.error).toMatch(/does not fall back to WebGL/)
    expect(env.loadHdri).not.toHaveBeenCalled()
    renderer.dispose()
  })

  it('reuses generated sphere maps for orbit-only updates and updates the orbit uniform', async () => {
    const env = fakeRendererEnv({ maxTextureDimension2D: 4096 })
    const renderer = await WebGpuPreviewRenderer.create(env.canvas, {
      gpu: env.gpu,
      loadHdri: env.loadHdri,
    })
    const project = makeProject('1k')
    expect(await renderer.renderSphere(project, null, { yaw: 0, pitch: 0 })).toEqual({ ok: true })
    const mapTexturesAfterFirst = env.createdTextures.filter(
      (texture) => texture.format === 'rgba8unorm' && texture.size[0] === 1024,
    ).length
    expect(mapTexturesAfterFirst).toBeGreaterThan(0)

    expect(await renderer.renderSphere(project, null, { yaw: 0.5, pitch: 0.2 })).toEqual({
      ok: true,
    })
    const mapTexturesAfterOrbit = env.createdTextures.filter(
      (texture) => texture.format === 'rgba8unorm' && texture.size[0] === 1024,
    ).length
    expect(mapTexturesAfterOrbit).toBe(mapTexturesAfterFirst)
    expect(env.loadHdri).toHaveBeenCalledTimes(1)
    expect(
      env.writeBufferCalls.some((call) => {
        const data = call.data as Float32Array
        return (
          data.length === 4 &&
          Math.abs(data[0] - 0.5) < 1e-6 &&
          Math.abs(data[1] - 0.2) < 1e-6
        )
      }),
    ).toBe(true)
    renderer.dispose()
  })

  it('surfaces bundled HDRI load and decode failures without falling back', async () => {
    const missing = fakeRendererEnv({
      loadHdri: async () => {
        throw new Error('HDRI asset not found')
      },
    })
    const missingRenderer = await WebGpuPreviewRenderer.create(missing.canvas, {
      gpu: missing.gpu,
      loadHdri: missing.loadHdri,
    })
    const missingResult = await missingRenderer.renderSphere(makeProject('1k'), null)
    expect(missingResult.ok).toBe(false)
    if (!missingResult.ok) {
      expect(missingResult.error).toMatch(/Bundled HDRI/)
      expect(missingResult.error).toMatch(/WebGL/)
    }
    missingRenderer.dispose()

    const invalid = fakeRendererEnv({
      loadHdri: async () => new TextEncoder().encode('not an hdr'),
    })
    const invalidRenderer = await WebGpuPreviewRenderer.create(invalid.canvas, {
      gpu: invalid.gpu,
      loadHdri: invalid.loadHdri,
    })
    const invalidResult = await invalidRenderer.renderSphere(makeProject('1k'), null)
    expect(invalidResult.ok).toBe(false)
    if (!invalidResult.ok) {
      expect(invalidResult.error).toMatch(/Radiance RGBE/)
      expect(invalidResult.error).toMatch(/WebGL/)
    }
    invalidRenderer.dispose()
  })
})
