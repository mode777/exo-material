import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MaterialProject } from '../graph/types'
import {
  createFakeBindGroup,
  createFakeBindGroupLayout,
  createFakePipeline,
  createFakePipelineLayout,
  createFakeShaderModule,
  type FakeBindGroupLayout,
  type FakeBindGroupLayoutEntry,
  type FakeRenderPipelineDescriptor,
} from '../test/fakeWebGpuLayout'
import { SphereMapRenderer, SPHERE_PREVIEW_MAP_SIZE } from './sphereMapRenderer'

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
globals.GPUShaderStage = { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 }

afterEach(() => {
  vi.unstubAllGlobals()
})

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

interface FakeTexture {
  descriptor: { size: number[]; format: string; usage: number }
  createView: ReturnType<typeof vi.fn>
  destroy: ReturnType<typeof vi.fn>
}

interface FakeBuffer {
  descriptor: { size: number; usage: number }
  destroy: ReturnType<typeof vi.fn>
  mapAsync: ReturnType<typeof vi.fn>
  getMappedRange: ReturnType<typeof vi.fn>
  unmap: ReturnType<typeof vi.fn>
}

function fakeSphereEnv(options: { maxTextureDimension2D?: number; pixelPattern?: number[] } = {}) {
  const pattern = options.pixelPattern ?? [10, 20, 30, 255]
  const createdTextures: FakeTexture[] = []
  const createdBuffers: FakeBuffer[] = []
  const queue = {
    writeTexture: vi.fn(),
    writeBuffer: vi.fn(),
    submit: vi.fn(),
    copyExternalImageToTexture: vi.fn(),
  }
  const shaderModules: string[] = []
  const pass = {
    setPipeline: vi.fn(),
    setBindGroup: vi.fn(),
    draw: vi.fn(),
    end: vi.fn(),
  }
  const copyTextureToBuffer = vi.fn()
  const encoder = {
    beginRenderPass: vi.fn(() => pass),
    copyTextureToBuffer,
    finish: vi.fn(() => 'commands'),
  }
  const device = {
    limits: { maxTextureDimension2D: options.maxTextureDimension2D ?? 4096 },
    queue,
    createBuffer: vi.fn((descriptor: { size: number; usage: number }) => {
      const mappedArray = new Uint8Array(descriptor.size)
      for (let index = 0; index < mappedArray.length; index += 4) {
        mappedArray[index] = pattern[0]
        mappedArray[index + 1] = pattern[1]
        mappedArray[index + 2] = pattern[2]
        mappedArray[index + 3] = pattern[3]
      }
      const buffer: FakeBuffer = {
        descriptor,
        destroy: vi.fn(),
        mapAsync: vi.fn(async () => undefined),
        getMappedRange: vi.fn(() => mappedArray.buffer),
        unmap: vi.fn(),
      }
      createdBuffers.push(buffer)
      return buffer
    }),
    createSampler: vi.fn(() => ({})),
    createTexture: vi.fn((descriptor: { size: number[]; format: string; usage: number }) => {
      const texture: FakeTexture = {
        descriptor,
        createView: vi.fn(() => ({ viewOf: descriptor })),
        destroy: vi.fn(),
      }
      createdTextures.push(texture)
      return texture
    }),
    createShaderModule: vi.fn((descriptor: { code: string }) => {
      shaderModules.push(descriptor.code)
      return createFakeShaderModule(descriptor.code)
    }),
    createBindGroupLayout: vi.fn(
      (descriptor: { label?: string; entries: FakeBindGroupLayoutEntry[] }) =>
        createFakeBindGroupLayout(descriptor),
    ),
    createPipelineLayout: vi.fn(
      (descriptor: { label?: string; bindGroupLayouts: FakeBindGroupLayout[] }) =>
        createFakePipelineLayout(descriptor),
    ),
    createRenderPipelineAsync: vi.fn(async (descriptor: FakeRenderPipelineDescriptor) =>
      createFakePipeline(descriptor),
    ),
    createBindGroup: vi.fn(
      (descriptor: { layout?: unknown; entries?: Array<{ binding: number }> }) =>
        createFakeBindGroup(descriptor),
    ),
    createCommandEncoder: vi.fn(() => encoder),
    destroy: vi.fn(),
  }
  const adapter = { requestDevice: vi.fn(async () => device) }
  const gpu = {
    requestAdapter: vi.fn(async () => adapter),
  } as unknown as GPU
  return {
    gpu,
    device,
    queue,
    encoder,
    createdTextures,
    createdBuffers,
    copyTextureToBuffer,
    shaderModules,
  }
}

describe('SphereMapRenderer WebGPU map generation', () => {
  it('fails with an actionable error when WebGPU is unavailable or has no adapter', async () => {
    await expect(SphereMapRenderer.create({ gpu: null })).rejects.toThrow(
      /does not fall back to WebGL for map generation/,
    )
    const gpu = {
      requestAdapter: vi.fn(async () => null),
    } as unknown as GPU
    await expect(SphereMapRenderer.create({ gpu })).rejects.toThrow(/No WebGPU adapter/)
  })

  it('renders connected maps at the target resolution, downsamples for readback and fills defaults', async () => {
    const env = fakeSphereEnv({ maxTextureDimension2D: 4096 })
    const renderer = await SphereMapRenderer.create({ gpu: env.gpu })
    const result = await renderer.renderSphereMaps(makeProject('2k'), null)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.resolution).toBe(2048)
    expect(result.width).toBe(SPHERE_PREVIEW_MAP_SIZE)
    expect(result.height).toBe(SPHERE_PREVIEW_MAP_SIZE)
    expect(result.maps.baseColor.width).toBe(SPHERE_PREVIEW_MAP_SIZE)
    expect(result.maps.baseColor.pixels).toHaveLength(
      SPHERE_PREVIEW_MAP_SIZE * SPHERE_PREVIEW_MAP_SIZE * 4,
    )
    expect([...result.maps.baseColor.pixels.slice(0, 4)]).toEqual([10, 20, 30, 255])
    expect([...result.maps.normal.pixels.slice(0, 4)]).toEqual([128, 128, 255, 255])
    expect([...result.maps.roughness.pixels.slice(0, 4)]).toEqual([128, 128, 128, 255])
    expect([...result.maps.metalness.pixels.slice(0, 4)]).toEqual([0, 0, 0, 255])
    expect([...result.maps.ao.pixels.slice(0, 4)]).toEqual([255, 255, 255, 255])

    expect(
      env.createdTextures.some(
        (texture) =>
          texture.descriptor.format === 'rgba8unorm' &&
          texture.descriptor.size[0] === 2048 &&
          texture.descriptor.size[1] === 2048,
      ),
    ).toBe(true)
    expect(
      env.createdTextures.some(
        (texture) =>
          texture.descriptor.format === 'rgba8unorm' &&
          texture.descriptor.size[0] === SPHERE_PREVIEW_MAP_SIZE &&
          texture.descriptor.size[1] === SPHERE_PREVIEW_MAP_SIZE &&
          (texture.descriptor.usage & 1) !== 0,
      ),
    ).toBe(true)
    expect(env.copyTextureToBuffer).toHaveBeenCalledTimes(1)
    renderer.dispose()
  })

  it('falls back to 1024 when a 4k target exceeds the device texture limit', async () => {
    const env = fakeSphereEnv({ maxTextureDimension2D: 2048 })
    const renderer = await SphereMapRenderer.create({ gpu: env.gpu })
    const result = await renderer.renderSphereMaps(makeProject('4k'), null)

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.resolution).toBe(1024)
    expect(
      env.createdTextures.some(
        (texture) => texture.descriptor.format === 'rgba8unorm' && texture.descriptor.size[0] === 1024,
      ),
    ).toBe(true)
    expect(
      env.createdTextures.some(
        (texture) => texture.descriptor.format === 'rgba8unorm' && texture.descriptor.size[0] === 4096,
      ),
    ).toBe(false)
    renderer.dispose()
  })

  it('returns an actionable error when 1024 is unsupported', async () => {
    const env = fakeSphereEnv({ maxTextureDimension2D: 512 })
    const renderer = await SphereMapRenderer.create({ gpu: env.gpu })
    const result = await renderer.renderSphereMaps(makeProject('1k'), null)

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toMatch(/1024x1024/)
    expect(result.error).toMatch(/does not lower the sphere map resolution or move map generation off WebGPU/)
    expect(
      env.createdTextures.some(
        (texture) => texture.descriptor.format === 'rgba8unorm' && texture.descriptor.size[0] === 1024,
      ),
    ).toBe(false)
    renderer.dispose()
  })

  it('reuses preview maps for orbit-only updates and regenerates on project or resolution changes', async () => {
    const env = fakeSphereEnv({ maxTextureDimension2D: 4096 })
    const renderer = await SphereMapRenderer.create({ gpu: env.gpu })
    const project = makeProject('1k')
    const first = await renderer.renderSphereMaps(project, null, { yaw: 0, pitch: 0 })
    expect(first.ok).toBe(true)

    const texturesAfterFirst = env.device.createTexture.mock.calls.length
    const buffersAfterFirst = env.device.createBuffer.mock.calls.length
    const submitsAfterFirst = env.queue.submit.mock.calls.length

    const orbited = await renderer.renderSphereMaps(project, null, { yaw: 0.5, pitch: 0.2 })
    expect(orbited.ok).toBe(true)
    expect(env.device.createTexture.mock.calls.length).toBe(texturesAfterFirst)
    expect(env.device.createBuffer.mock.calls.length).toBe(buffersAfterFirst)
    expect(env.queue.submit.mock.calls.length).toBe(submitsAfterFirst)

    const edited = makeProject('1k')
    edited.nodes[0].params.angle = 45
    await renderer.renderSphereMaps(edited, null)
    expect(env.device.createTexture.mock.calls.length).toBeGreaterThan(texturesAfterFirst)

    const texturesAfterEdit = env.device.createTexture.mock.calls.length
    await renderer.renderSphereMaps(makeProject('2k'), null)
    expect(env.device.createTexture.mock.calls.length).toBeGreaterThan(texturesAfterEdit)
    renderer.dispose()
  })

  it('compiles distinct Mix sphere pipelines when parameters or Factor connectivity change', async () => {
    const env = fakeSphereEnv({ maxTextureDimension2D: 4096 })
    const renderer = await SphereMapRenderer.create({ gpu: env.gpu })
    const mixProject = (blendType: string, factorConnected: boolean): MaterialProject => ({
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
        {
          id: 'mix',
          type: 'mix',
          x: 300,
          y: 0,
          params: {
            dataType: 'color',
            blendType,
            clampFactor: 'on',
            clampResult: 'off',
          },
        },
        { id: 'out', type: 'material-output', x: 450, y: 0, params: {} },
      ],
      connections: [
        { id: 'c1', from: { nodeId: 'grad', portId: 'out' }, to: { nodeId: 'ramp', portId: 'in' } },
        { id: 'c2', from: { nodeId: 'ramp', portId: 'out' }, to: { nodeId: 'mix', portId: 'a' } },
        { id: 'c3', from: { nodeId: 'ramp', portId: 'out' }, to: { nodeId: 'mix', portId: 'b' } },
        ...(factorConnected
          ? [
              {
                id: 'c4',
                from: { nodeId: 'grad', portId: 'out' },
                to: { nodeId: 'mix', portId: 'factor' },
              },
            ]
          : []),
        { id: 'c5', from: { nodeId: 'mix', portId: 'out' }, to: { nodeId: 'out', portId: 'baseColor' } },
      ],
      exportSettings: { resolution: '1k', format: 'jpg', jpgQuality: 0.9 },
    })

    const first = await renderer.renderSphereMaps(mixProject('multiply', false), null)
    expect(first.ok).toBe(true)
    const pipelinesAfterFirst = env.device.createRenderPipelineAsync.mock.calls.length
    const modulesAfterFirst = env.shaderModules.length
    expect(env.shaderModules.some((code) => code.includes('mix(a, a * b, k)'))).toBe(true)

    const changed = await renderer.renderSphereMaps(mixProject('screen', false), null)
    expect(changed.ok).toBe(true)
    expect(env.device.createRenderPipelineAsync).toHaveBeenCalledTimes(pipelinesAfterFirst + 1)
    expect(env.shaderModules.length).toBe(modulesAfterFirst + 1)
    expect(env.shaderModules.slice(modulesAfterFirst)).toEqual([
      expect.stringContaining('let screened ='),
    ])

    const connected = await renderer.renderSphereMaps(mixProject('screen', true), null)
    expect(connected.ok).toBe(true)
    expect(env.device.createRenderPipelineAsync).toHaveBeenCalledTimes(pipelinesAfterFirst + 2)
    expect(env.shaderModules.length).toBe(modulesAfterFirst + 2)
    expect(env.shaderModules.slice(modulesAfterFirst + 1)).toEqual([
      expect.stringContaining('let factor = textureSampleLevel(tex2, samp, uv, 0.0).r;'),
    ])
    renderer.dispose()
  })

  it('generates Base Color sphere maps for a Color Mix with two Material Input Diffuse maps and either Factor state using explicit layouts', async () => {
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => ({ width: 2, height: 2, close: vi.fn() })),
    )
    const env = fakeSphereEnv({ maxTextureDimension2D: 4096 })
    const renderer = await SphereMapRenderer.create({ gpu: env.gpu })
    const workspace = {
      readText: vi.fn(async (path: string) => ({
        path,
        version: 'v1',
        text: JSON.stringify({
          selection: { maps: [{ key: 'Diffuse', file: 'diffuse.png' }] },
        }),
      })),
      readBinary: vi.fn(async (path: string) => ({
        path,
        version: 'v1',
        bytes: new ArrayBuffer(4),
      })),
    }
    const mixProject = (factorConnected: boolean): MaterialProject => ({
      schemaVersion: 1,
      nodes: [
        { id: 'mat-a', type: 'material', x: 0, y: 0, params: { folder: '/rocks' } },
        { id: 'mat-b', type: 'material', x: 0, y: 100, params: { folder: '/sand' } },
        { id: 'factor-src', type: 'gradient', x: 0, y: 200, params: { angle: 0, scale: 1 } },
        {
          id: 'mix',
          type: 'mix',
          x: 200,
          y: 0,
          params: {
            dataType: 'color',
            blendType: 'multiply',
            clampFactor: 'on',
            clampResult: 'off',
          },
        },
        { id: 'out', type: 'material-output', x: 400, y: 0, params: {} },
      ],
      connections: [
        { id: 'c1', from: { nodeId: 'mat-a', portId: 'diffuse' }, to: { nodeId: 'mix', portId: 'a' } },
        { id: 'c2', from: { nodeId: 'mat-b', portId: 'diffuse' }, to: { nodeId: 'mix', portId: 'b' } },
        ...(factorConnected
          ? [
              {
                id: 'c3',
                from: { nodeId: 'factor-src', portId: 'out' },
                to: { nodeId: 'mix', portId: 'factor' },
              },
            ]
          : []),
        {
          id: 'c4',
          from: { nodeId: 'mix', portId: 'out' },
          to: { nodeId: 'out', portId: 'baseColor' },
        },
      ],
      exportSettings: { resolution: '1k', format: 'jpg', jpgQuality: 0.9 },
    })

    const unconnected = await renderer.renderSphereMaps(mixProject(false), workspace)
    expect(unconnected.ok).toBe(true)
    const connected = await renderer.renderSphereMaps(mixProject(true), workspace)
    expect(connected.ok).toBe(true)

    const mixPipelines = env.device.createRenderPipelineAsync.mock.calls
      .map((call: unknown[]) => call[0] as FakeRenderPipelineDescriptor)
      .filter((descriptor) =>
        descriptor.fragment?.module?.code?.includes('mix(a, a * b, k)') ?? false,
      )
    expect(mixPipelines).toHaveLength(2)
    for (const descriptor of mixPipelines) {
      expect(descriptor.layout).not.toBe('auto')
      expect(descriptor.layout).toEqual(expect.objectContaining({ __kind: 'pipelineLayout' }))
    }
    renderer.dispose()
  })

  it('disposes textures, buffers and the device', async () => {
    const env = fakeSphereEnv()
    const renderer = await SphereMapRenderer.create({ gpu: env.gpu })
    const result = await renderer.renderSphereMaps(makeProject('1k'), null)
    expect(result.ok).toBe(true)
    renderer.dispose()

    expect(env.createdTextures.length).toBeGreaterThan(0)
    for (const texture of env.createdTextures) {
      expect(texture.destroy).toHaveBeenCalled()
    }
    expect(env.createdBuffers.length).toBeGreaterThan(0)
    for (const buffer of env.createdBuffers) {
      expect(buffer.destroy).toHaveBeenCalled()
    }
    expect(env.device.destroy).toHaveBeenCalled()
    renderer.dispose()
    expect(env.device.destroy).toHaveBeenCalledTimes(1)
  })

  it('reports graph validation and map generation failures without throwing', async () => {
    const env = fakeSphereEnv()
    const renderer = await SphereMapRenderer.create({ gpu: env.gpu })
    const invalid: MaterialProject = {
      schemaVersion: 1,
      nodes: [{ id: 'out', type: 'material-output', x: 0, y: 0, params: {} }],
      connections: [],
      exportSettings: { resolution: '1k', format: 'jpg', jpgQuality: 0.9 },
    }
    const validation = await renderer.renderSphereMaps(invalid, null)
    expect(validation.ok).toBe(false)
    if (!validation.ok) expect(validation.error).toMatch(/^Graph validation failed:/)

    const missingWorkspace: MaterialProject = {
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
      exportSettings: { resolution: '1k', format: 'jpg', jpgQuality: 0.9 },
    }
    const generation = await renderer.renderSphereMaps(missingWorkspace, null)
    expect(generation.ok).toBe(false)
    if (!generation.ok) {
      expect(generation.error).toMatch(/PBR sphere map generation failed/)
      expect(generation.error).toMatch(/Workspace reader is unavailable/)
    }
    renderer.dispose()
  })
})
