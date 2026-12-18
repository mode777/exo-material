import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultParams, getNodeDefinition } from '../graph/catalog'
import type { GraphConnection, GraphNode, MaterialProject, ParamValues } from '../graph/types'
import {
  createFakeBindGroup,
  createFakeBindGroupLayout,
  createFakePipeline,
  createFakePipelineLayout,
  createFakeShaderModule,
  type FakeBindGroupLayout,
  type FakeBindGroupLayoutEntry,
  type FakePipeline,
  type FakeRenderPipelineDescriptor,
} from '../test/fakeWebGpuLayout'
import { NodePreviewRenderer } from './nodePreviewRenderer'
import type { PreviewWorkspaceReader } from './workspaceSources'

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

interface FakeGpuOptions {
  adapter?: 'ok' | 'null' | 'reject'
  pipelineReject?: boolean
  readbackColors?: Array<[number, number, number, number]>
}

function createFakeGpu(options: FakeGpuOptions = {}) {
  let readbackIndex = 0
  let textureIndex = 0
  const textures: Array<{
    id: number
    descriptor: GPUTextureDescriptor
    destroy: ReturnType<typeof vi.fn>
    createView: ReturnType<typeof vi.fn>
  }> = []
  const buffers: Array<{
    descriptor: GPUBufferDescriptor
    data: Uint8Array | null
    destroy: ReturnType<typeof vi.fn>
    mapAsync: ReturnType<typeof vi.fn>
    unmap: ReturnType<typeof vi.fn>
    getMappedRange: ReturnType<typeof vi.fn>
  }> = []
  const copyCalls: Array<{ source: unknown; destination: unknown; size: unknown }> = []
  const pipelines: FakePipeline[] = []
  const shaderModules: string[] = []
  const writeTexture = vi.fn()
  const writeBuffer = vi.fn()
  const submit = vi.fn()
  const copyExternalImageToTexture = vi.fn()
  const beginRenderPass = vi.fn(() => ({
    setPipeline: vi.fn(),
    setBindGroup: vi.fn(),
    draw: vi.fn(),
    end: vi.fn(),
  }))
  const createRenderPipelineAsync = vi.fn(async (descriptor: FakeRenderPipelineDescriptor) => {
    if (options.pipelineReject) throw new Error('pipeline boom')
    const pipeline = createFakePipeline(descriptor)
    pipelines.push(pipeline)
    return pipeline
  })
  const createCommandEncoder = vi.fn(() => ({
    beginRenderPass,
    copyTextureToBuffer: vi.fn(
      (source: unknown, destination: unknown, size: unknown) => {
        copyCalls.push({ source, destination, size })
      },
    ),
    finish: vi.fn(() => ({})),
  }))
  const device = {
    createSampler: vi.fn(() => ({})),
    createTexture: vi.fn((descriptor: GPUTextureDescriptor) => {
      const id = textureIndex++
      const createView = vi.fn(() => ({ __textureId: id }))
      const destroy = vi.fn()
      textures.push({ id, descriptor, destroy, createView })
      return { __id: id, createView, destroy }
    }),
    createBuffer: vi.fn((descriptor: GPUBufferDescriptor) => {
      const isReadback = (Number(descriptor.usage) & 1) !== 0
      let data: Uint8Array | null = null
      if (isReadback) {
        const color = options.readbackColors?.[readbackIndex] ?? [255, 255, 255, 255]
        readbackIndex += 1
        data = new Uint8Array(Number(descriptor.size))
        for (let offset = 0; offset < data.length; offset += 4) {
          data[offset] = color[0]
          data[offset + 1] = color[1]
          data[offset + 2] = color[2]
          data[offset + 3] = color[3]
        }
      }
      const buffer = {
        descriptor,
        data,
        destroy: vi.fn(),
        mapAsync: vi.fn(async () => undefined),
        unmap: vi.fn(),
        getMappedRange: vi.fn(() => data ?? new Uint8Array(Number(descriptor.size))),
      }
      buffers.push(buffer)
      return buffer
    }),
    createShaderModule: vi.fn((descriptor: GPUShaderModuleDescriptor) => {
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
    createRenderPipelineAsync,
    createBindGroup: vi.fn(
      (descriptor: { layout?: unknown; entries?: Array<{ binding: number }> }) =>
        createFakeBindGroup(descriptor),
    ),
    createCommandEncoder,
    queue: { writeTexture, writeBuffer, submit, copyExternalImageToTexture },
    destroy: vi.fn(),
  }
  const requestAdapter = vi.fn(async () => {
    if (options.adapter === 'reject') throw new Error('adapter boom')
    if (options.adapter === 'null') return null
    return { requestDevice: vi.fn(async () => device) }
  })
  const gpu = {
    requestAdapter,
    getPreferredCanvasFormat: vi.fn(() => 'bgra8unorm'),
  } as unknown as GPU
  return {
    gpu,
    device,
    requestAdapter,
    textures,
    buffers,
    copyCalls,
    pipelines,
    shaderModules,
    writeTexture,
    writeBuffer,
    submit,
    copyExternalImageToTexture,
    beginRenderPass,
    createRenderPipelineAsync,
    createCommandEncoder,
  }
}

function node(id: string, type: string, params: Partial<ParamValues> = {}): GraphNode {
  const definition = getNodeDefinition(type)
  if (!definition) throw new Error(`Unknown test node type ${type}`)
  const merged = defaultParams(definition)
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) merged[key] = value
  }
  return { id, type, x: 0, y: 0, params: merged }
}

function connect(
  id: string,
  fromNode: string,
  fromPort: string,
  toNode: string,
  toPort: string,
): GraphConnection {
  return { id, from: { nodeId: fromNode, portId: fromPort }, to: { nodeId: toNode, portId: toPort } }
}

function project(nodes: GraphNode[], connections: GraphConnection[] = []): MaterialProject {
  return {
    schemaVersion: 1,
    nodes,
    connections,
    exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
  }
}

function pixelAt(pixels: Uint8ClampedArray, x: number, y: number, size = 128) {
  const offset = (y * size + x) * 4
  return [...pixels.slice(offset, offset + 4)]
}

function workspaceReader(overrides: Partial<PreviewWorkspaceReader> = {}): PreviewWorkspaceReader {
  return {
    readText: vi.fn(async (path: string) => ({
      path,
      version: 'v1',
      text: JSON.stringify({
        selection: {
          maps: [
            { key: 'Diffuse', file: 'diffuse.png' },
            { key: 'nor_gl', file: 'normal.png' },
            { key: 'arm', file: 'arm.png' },
            { key: 'Displacement', file: 'height.png' },
          ],
        },
      }),
    })),
    readBinary: vi.fn(async (path: string) => ({
      path,
      version: 'v1',
      bytes: new ArrayBuffer(4),
    })),
    ...overrides,
  }
}

beforeEach(() => {
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => ({
      width: 2,
      height: 2,
      close: vi.fn(),
    })) as unknown as typeof createImageBitmap,
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('NodePreviewRenderer', () => {
  it('lazily requests its own WebGPU device and renders a 128x128 target with readback', async () => {
    const fake = createFakeGpu()
    const renderer = new NodePreviewRenderer({ gpu: fake.gpu })
    expect(fake.requestAdapter).not.toHaveBeenCalled()

    const result = await renderer.renderNodePreview(project([node('noise', 'noise')]), 'noise')
    expect(fake.requestAdapter).toHaveBeenCalledTimes(1)
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.error)
    expect(result.image.width).toBe(128)
    expect(result.image.height).toBe(128)
    expect(result.image.pixels).toHaveLength(128 * 128 * 4)

    const targetTextures = fake.textures.filter(
      (texture) =>
        Array.isArray(texture.descriptor.size) &&
        (texture.descriptor.size as number[])[0] === 128,
    )
    expect(targetTextures.length).toBeGreaterThan(0)
    for (const texture of targetTextures) {
      expect(texture.descriptor.size).toEqual([128, 128, 1])
      expect(texture.descriptor.format).toBe('rgba8unorm')
      expect(Number(texture.descriptor.usage) & GPUTextureUsage.RENDER_ATTACHMENT).not.toBe(0)
      expect(Number(texture.descriptor.usage) & GPUTextureUsage.TEXTURE_BINDING).not.toBe(0)
      expect(Number(texture.descriptor.usage) & GPUTextureUsage.COPY_SRC).not.toBe(0)
    }
    expect(fake.copyCalls).toHaveLength(1)
    expect(fake.copyCalls[0].size).toEqual({ width: 128, height: 128, depthOrArrayLayers: 1 })
    expect(fake.beginRenderPass).toHaveBeenCalledTimes(1)

    await renderer.renderNodePreview(project([node('noise', 'noise')]), 'noise')
    expect(fake.requestAdapter).toHaveBeenCalledTimes(1)
    renderer.dispose()
  })

  it('composes multi-output node pixels in output port order', async () => {
    const fake = createFakeGpu({
      readbackColors: [
        [255, 0, 0, 255],
        [0, 255, 0, 255],
        [0, 0, 255, 255],
        [255, 255, 0, 255],
      ],
    })
    const renderer = new NodePreviewRenderer({ gpu: fake.gpu })
    const graph = project(
      [node('grad', 'gradient'), node('split', 'channel-split')],
      [connect('c1', 'grad', 'out', 'split', 'in')],
    )
    const result = await renderer.renderNodePreview(graph, 'split')
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.error)
    expect(fake.copyCalls).toHaveLength(4)
    expect(pixelAt(result.image.pixels, 32, 32)).toEqual([255, 0, 0, 255])
    expect(pixelAt(result.image.pixels, 96, 32)).toEqual([0, 255, 0, 255])
    expect(pixelAt(result.image.pixels, 32, 96)).toEqual([0, 0, 255, 255])
    expect(pixelAt(result.image.pixels, 96, 96)).toEqual([255, 255, 0, 255])
    renderer.dispose()
  })

  it('composes the six Decompose Material outputs and reports missing channels', async () => {
    const fake = createFakeGpu({
      readbackColors: [
        [255, 0, 0, 255],
        [0, 255, 0, 255],
        [0, 0, 255, 255],
        [255, 255, 0, 255],
        [255, 0, 255, 255],
        [0, 255, 255, 255],
      ],
    })
    const workspace = workspaceReader()
    const renderer = new NodePreviewRenderer({ gpu: fake.gpu })
    const fullGraph = project(
      [
        node('mat', 'material', { folder: '/rocks' }),
        node('compose', 'compose-material'),
        node('decompose', 'decompose-material'),
      ],
      [
        connect('c1', 'mat', 'diffuse', 'compose', 'baseColor'),
        connect('c2', 'mat', 'normal', 'compose', 'normal'),
        connect('c3', 'mat', 'roughness', 'compose', 'roughness'),
        connect('c4', 'mat', 'metalness', 'compose', 'metalness'),
        connect('c5', 'mat', 'ao', 'compose', 'ao'),
        connect('c6', 'mat', 'height', 'compose', 'height'),
        connect('c7', 'compose', 'material', 'decompose', 'material'),
      ],
    )
    const full = await renderer.renderNodePreview(fullGraph, 'decompose', workspace)
    expect(full.ok).toBe(true)
    if (!full.ok) throw new Error(full.error)
    expect(fake.copyCalls).toHaveLength(6)
    expect(pixelAt(full.image.pixels, 20, 32)).toEqual([255, 0, 0, 255])
    expect(pixelAt(full.image.pixels, 64, 32)).toEqual([0, 255, 0, 255])
    expect(pixelAt(full.image.pixels, 20, 96)).toEqual([255, 255, 0, 255])
    expect(pixelAt(full.image.pixels, 105, 96)).toEqual([0, 255, 255, 255])

    const partialGraph = project(
      [
        node('mat', 'material', { folder: '/rocks' }),
        node('compose', 'compose-material'),
        node('decompose', 'decompose-material'),
      ],
      [
        connect('c1', 'mat', 'diffuse', 'compose', 'baseColor'),
        connect('c2', 'compose', 'material', 'decompose', 'material'),
      ],
    )
    const partial = await renderer.renderNodePreview(partialGraph, 'decompose', workspace)
    expect(partial.ok).toBe(false)
    if (!partial.ok) expect(partial.error).toMatch(/Missing material channel "normal"/)
    renderer.dispose()
  })

  it('resolves material sources through the workspace reader and reuses source textures and pipelines', async () => {
    const fake = createFakeGpu({
      readbackColors: [
        [10, 10, 10, 255],
        [20, 20, 20, 255],
        [30, 30, 30, 255],
        [40, 40, 40, 255],
        [50, 50, 50, 255],
        [60, 60, 60, 255],
      ],
    })
    const workspace = workspaceReader()
    const renderer = new NodePreviewRenderer({ gpu: fake.gpu })
    const graph = project([node('mat', 'material', { folder: '/rocks' })])

    const first = await renderer.renderNodePreview(graph, 'mat', workspace)
    expect(first.ok).toBe(true)
    if (!first.ok) throw new Error(first.error)
    expect(workspace.readText).toHaveBeenCalledWith('/rocks/metadata.json')
    expect(fake.copyExternalImageToTexture).toHaveBeenCalledTimes(4)
    expect(workspace.readBinary).toHaveBeenCalledTimes(4)
    expect(fake.copyCalls).toHaveLength(6)

    const pipelinesAfterFirst = fake.createRenderPipelineAsync.mock.calls.length
    const shaderModulesAfterFirst = fake.shaderModules.length
    const second = await renderer.renderNodePreview(graph, 'mat', workspace)
    expect(second.ok).toBe(true)
    expect(workspace.readBinary).toHaveBeenCalledTimes(4)
    expect(fake.copyExternalImageToTexture).toHaveBeenCalledTimes(4)
    expect(fake.createRenderPipelineAsync.mock.calls.length).toBe(pipelinesAfterFirst)
    expect(fake.shaderModules.length).toBe(shaderModulesAfterFirst)
    renderer.dispose()
  })

  it('resolves image source paths and reports unreadable sources as failures', async () => {
    const fake = createFakeGpu()
    const renderer = new NodePreviewRenderer({ gpu: fake.gpu })
    const graph = project([node('img', 'image', { path: '/textures/rock.png' })])
    const failingWorkspace = workspaceReader({
      readBinary: vi.fn(async () => {
        throw new Error('missing file')
      }),
    })
    const failed = await renderer.renderNodePreview(graph, 'img', failingWorkspace)
    expect(failed).toEqual({
      ok: false,
      error: expect.stringContaining('Could not read image'),
    })

    const workspace = workspaceReader()
    const ok = await renderer.renderNodePreview(graph, 'img', workspace)
    expect(ok.ok).toBe(true)
    expect(workspace.readBinary).toHaveBeenCalledWith('/textures/rock.png')
    renderer.dispose()
  })

  it('reuses shader pipelines across renders of the same node type', async () => {
    const fake = createFakeGpu()
    const renderer = new NodePreviewRenderer({ gpu: fake.gpu })
    const graph = project([node('noise', 'noise')])
    await renderer.renderNodePreview(graph, 'noise')
    await renderer.renderNodePreview(graph, 'noise')
    expect(fake.createRenderPipelineAsync).toHaveBeenCalledTimes(1)
    expect(fake.shaderModules).toHaveLength(1)
    renderer.dispose()
  })

  it('compiles distinct Mix pipelines when parameters or Factor connectivity change', async () => {
    const fake = createFakeGpu()
    const renderer = new NodePreviewRenderer({ gpu: fake.gpu })
    const mixGraph = (blendType: string, factorConnected: boolean) =>
      project(
        [node('grad', 'gradient'), node('ramp', 'color-ramp'), node('mix', 'mix', { blendType })],
        [
          connect('c1', 'grad', 'out', 'ramp', 'in'),
          connect('c2', 'ramp', 'out', 'mix', 'a'),
          connect('c3', 'ramp', 'out', 'mix', 'b'),
          ...(factorConnected ? [connect('c4', 'grad', 'out', 'mix', 'factor')] : []),
        ],
      )

    const first = await renderer.renderNodePreview(mixGraph('multiply', false), 'mix')
    expect(first.ok).toBe(true)
    const pipelinesAfterFirst = fake.createRenderPipelineAsync.mock.calls.length
    const modulesAfterFirst = fake.shaderModules.length
    expect(fake.shaderModules.some((code) => code.includes('mix(a, a * b, k)'))).toBe(true)

    const changed = await renderer.renderNodePreview(mixGraph('screen', false), 'mix')
    expect(changed.ok).toBe(true)
    expect(fake.createRenderPipelineAsync).toHaveBeenCalledTimes(pipelinesAfterFirst + 1)
    expect(fake.shaderModules.length).toBe(modulesAfterFirst + 1)
    expect(fake.shaderModules.slice(modulesAfterFirst)).toEqual([
      expect.stringContaining('let screened ='),
    ])

    const connected = await renderer.renderNodePreview(mixGraph('screen', true), 'mix')
    expect(connected.ok).toBe(true)
    expect(fake.createRenderPipelineAsync).toHaveBeenCalledTimes(pipelinesAfterFirst + 2)
    expect(fake.shaderModules.length).toBe(modulesAfterFirst + 2)
    expect(fake.shaderModules.slice(modulesAfterFirst + 1)).toEqual([
      expect.stringContaining('let factor = textureSampleLevel(tex2, samp, uv, 0.0).r;'),
    ])
    renderer.dispose()
  })

  it('renders a Color Mix with two Material Input Diffuse maps and unconnected or connected Factor using explicit layouts', async () => {
    const fake = createFakeGpu()
    const workspace = workspaceReader()
    const renderer = new NodePreviewRenderer({ gpu: fake.gpu })
    const mixGraph = (factorConnected: boolean) =>
      project(
        [
          node('mat-a', 'material', { folder: '/rocks' }),
          node('mat-b', 'material', { folder: '/sand' }),
          node('factor-src', 'gradient', { angle: 0, scale: 1 }),
          node('mix', 'mix', { dataType: 'color', blendType: 'multiply' }),
        ],
        [
          connect('c1', 'mat-a', 'diffuse', 'mix', 'a'),
          connect('c2', 'mat-b', 'diffuse', 'mix', 'b'),
          ...(factorConnected ? [connect('c3', 'factor-src', 'out', 'mix', 'factor')] : []),
        ],
      )

    const unconnected = await renderer.renderNodePreview(mixGraph(false), 'mix', workspace)
    expect(unconnected.ok).toBe(true)
    const connected = await renderer.renderNodePreview(mixGraph(true), 'mix', workspace)
    expect(connected.ok).toBe(true)

    const mixPipelines = fake.createRenderPipelineAsync.mock.calls
      .map((call) => call[0] as FakeRenderPipelineDescriptor)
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

  it('renders Channel Split and Channel Merge previews with unused params using explicit layouts', async () => {
    const fake = createFakeGpu()
    const renderer = new NodePreviewRenderer({ gpu: fake.gpu })
    const graph = project(
      [
        node('grad', 'gradient'),
        node('ramp', 'color-ramp'),
        node('split', 'channel-split'),
        node('merge', 'channel-merge'),
      ],
      [
        connect('c1', 'grad', 'out', 'ramp', 'in'),
        connect('c2', 'ramp', 'out', 'split', 'in'),
        connect('c3', 'split', 'r', 'merge', 'r'),
        connect('c4', 'split', 'g', 'merge', 'g'),
        connect('c5', 'split', 'b', 'merge', 'b'),
        connect('c6', 'split', 'a', 'merge', 'a'),
      ],
    )

    await expect(renderer.renderNodePreview(graph, 'split')).resolves.toMatchObject({ ok: true })
    await expect(renderer.renderNodePreview(graph, 'merge')).resolves.toMatchObject({ ok: true })

    const nodePipelines = fake.createRenderPipelineAsync.mock.calls
      .map((call) => call[0] as FakeRenderPipelineDescriptor)
      .filter((descriptor) =>
        descriptor.fragment?.module?.code?.includes('struct Params') ?? false,
      )
    expect(nodePipelines.length).toBeGreaterThanOrEqual(3)
    for (const descriptor of nodePipelines) {
      expect(descriptor.layout).not.toBe('auto')
      expect(descriptor.layout).toEqual(expect.objectContaining({ __kind: 'pipelineLayout' }))
    }
    renderer.dispose()
  })

  it('maps plan, adapter, device, pipeline, and source failures to structured results', async () => {
    const noGpu = new NodePreviewRenderer({ gpu: null })
    const noGpuResult = await noGpu.renderNodePreview(project([node('noise', 'noise')]), 'noise')
    expect(noGpuResult.ok).toBe(false)
    if (!noGpuResult.ok) expect(noGpuResult.error).toMatch(/does not fall back to WebGL/)

    const noAdapter = new NodePreviewRenderer({ gpu: createFakeGpu({ adapter: 'null' }).gpu })
    const noAdapterResult = await noAdapter.renderNodePreview(
      project([node('noise', 'noise')]),
      'noise',
    )
    expect(noAdapterResult.ok).toBe(false)

    const rejected = new NodePreviewRenderer({ gpu: createFakeGpu({ adapter: 'reject' }).gpu })
    const rejectedResult = await rejected.renderNodePreview(
      project([node('noise', 'noise')]),
      'noise',
    )
    expect(rejectedResult.ok).toBe(false)
    if (!rejectedResult.ok) expect(rejectedResult.error).toContain('adapter boom')

    const pipelineFailure = new NodePreviewRenderer({
      gpu: createFakeGpu({ pipelineReject: true }).gpu,
    })
    const pipelineResult = await pipelineFailure.renderNodePreview(
      project([node('noise', 'noise')]),
      'noise',
    )
    expect(pipelineResult.ok).toBe(false)
    if (!pipelineResult.ok) expect(pipelineResult.error).toContain('pipeline boom')

    const fake = createFakeGpu()
    const renderer = new NodePreviewRenderer({ gpu: fake.gpu })
    const planFailure = await renderer.renderNodePreview(project([node('blur', 'blur')]), 'blur')
    expect(planFailure.ok).toBe(false)
    if (!planFailure.ok) expect(planFailure.error).toContain('Required input')
    renderer.dispose()
  })

  it('never attempts a WebGL or canvas fallback when WebGPU is unavailable', async () => {
    const getContext = vi.fn()
    const createElement = vi.fn(() => ({ getContext }))
    vi.stubGlobal('document', { createElement })
    const renderer = new NodePreviewRenderer({ gpu: null })
    const result = await renderer.renderNodePreview(project([node('noise', 'noise')]), 'noise')
    expect(result.ok).toBe(false)
    expect(createElement).not.toHaveBeenCalled()
    expect(getContext).not.toHaveBeenCalled()
  })

  it('disposes step textures after each render and device/source textures on dispose', async () => {
    const fake = createFakeGpu()
    const renderer = new NodePreviewRenderer({ gpu: fake.gpu })
    const workspace = workspaceReader()
    await renderer.renderNodePreview(project([node('mat', 'material', { folder: '/rocks' })]), 'mat', workspace)
    const stepTextures = fake.textures.filter(
      (texture) =>
        Array.isArray(texture.descriptor.size) &&
        (texture.descriptor.size as number[])[0] === 128,
    )
    const sourceOrFallback = fake.textures.filter(
      (texture) =>
        Array.isArray(texture.descriptor.size) &&
        (texture.descriptor.size as number[])[0] !== 128,
    )
    expect(stepTextures.length).toBeGreaterThan(0)
    for (const texture of stepTextures) expect(texture.destroy).toHaveBeenCalled()
    for (const texture of sourceOrFallback) expect(texture.destroy).not.toHaveBeenCalled()
    for (const buffer of fake.buffers) expect(buffer.destroy).toHaveBeenCalled()

    renderer.dispose()
    for (const texture of sourceOrFallback) expect(texture.destroy).toHaveBeenCalled()
    expect(fake.device.destroy).toHaveBeenCalledTimes(1)
    renderer.dispose()
    expect(fake.device.destroy).toHaveBeenCalledTimes(1)

    const afterDispose = await renderer.renderNodePreview(
      project([node('noise', 'noise')]),
      'noise',
    )
    expect(afterDispose.ok).toBe(false)
  })
})
