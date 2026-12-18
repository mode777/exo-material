import { afterEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_MAP_RGBA, PBR_MAPS, defaultParams, getNodeDefinition } from '../graph/catalog'
import type { GraphConnection, GraphNode, MaterialProject, ParamValues } from '../graph/types'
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
import { buildPreviewPlan } from './graphPlan'
import {
  WebGpuExportRenderer,
  createDefaultMapPixels,
  packAlignedRows,
} from './mapExporter'

const globals = globalThis as unknown as Record<string, unknown>
globals.GPUShaderStage = { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 }

afterEach(() => {
  vi.unstubAllGlobals()
})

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

function project(nodes: GraphNode[], connections: GraphConnection[]): MaterialProject {
  return {
    schemaVersion: 1,
    nodes,
    connections,
    exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
  }
}

function fakeExportGpu() {
  const shaderModules: string[] = []
  const device = {
    createSampler: vi.fn(() => ({})),
    createTexture: vi.fn(() => ({ createView: vi.fn(() => ({})), destroy: vi.fn() })),
    createBuffer: vi.fn((descriptor: { size: number; usage: number }) => {
      const isReadback = (descriptor.usage & GPUBufferUsage.MAP_READ) !== 0
      const data = new Uint8Array(descriptor.size)
      if (isReadback) data.fill(77)
      return {
        destroy: vi.fn(),
        mapAsync: vi.fn(async () => undefined),
        unmap: vi.fn(),
        getMappedRange: vi.fn(() => data.buffer),
      }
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
    createCommandEncoder: vi.fn(() => ({
      beginRenderPass: vi.fn(() => ({
        setPipeline: vi.fn(),
        setBindGroup: vi.fn(),
        draw: vi.fn(),
        end: vi.fn(),
      })),
      copyTextureToBuffer: vi.fn(),
      finish: vi.fn(() => ({})),
    })),
    queue: {
      writeTexture: vi.fn(),
      writeBuffer: vi.fn(),
      submit: vi.fn(),
      copyExternalImageToTexture: vi.fn(),
    },
    destroy: vi.fn(),
  }
  const gpu = {
    requestAdapter: vi.fn(async () => ({
      requestDevice: vi.fn(async () => device),
    })),
  } as unknown as GPU
  return { gpu, device, shaderModules }
}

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

  it('renders material-connected graphs the same as equivalent direct connections', async () => {
    vi.stubGlobal('GPUTextureUsage', {
      COPY_SRC: 1,
      COPY_DST: 2,
      TEXTURE_BINDING: 4,
      RENDER_ATTACHMENT: 16,
    })
    vi.stubGlobal('GPUBufferUsage', {
      MAP_READ: 1,
      COPY_DST: 8,
      UNIFORM: 64,
    })
    vi.stubGlobal('GPUMapMode', { READ: 1, WRITE: 2 })

    const direct = project(
      [node('grad', 'gradient'), node('ramp', 'color-ramp'), node('out', 'material-output')],
      [
        connect('c1', 'grad', 'out', 'ramp', 'in'),
        connect('c2', 'ramp', 'out', 'out', 'baseColor'),
        connect('c3', 'grad', 'out', 'out', 'roughness'),
      ],
    )
    const material = project(
      [
        node('grad', 'gradient'),
        node('ramp', 'color-ramp'),
        node('compose', 'compose-material'),
        node('out', 'material-output'),
      ],
      [
        connect('c1', 'grad', 'out', 'ramp', 'in'),
        connect('c2', 'ramp', 'out', 'compose', 'baseColor'),
        connect('c3', 'grad', 'out', 'compose', 'roughness'),
        connect('c4', 'compose', 'material', 'out', 'material'),
      ],
    )

    for (const map of ['baseColor', 'roughness']) {
      const directPlan = buildPreviewPlan(direct, map, 2)
      const materialPlan = buildPreviewPlan(material, map, 2)
      expect(directPlan.ok).toBe(true)
      expect(materialPlan.ok).toBe(true)
      if (!directPlan.ok || !materialPlan.ok) return
      expect(materialPlan.plan.outputTextureKey).toBe(directPlan.plan.outputTextureKey)
      expect(materialPlan.plan.steps).toEqual(directPlan.plan.steps)
    }

    const renderer = await WebGpuExportRenderer.create({ gpu: fakeExportGpu().gpu })
    const directBase = await renderer.renderMapPixels(direct, 'baseColor', 2, null)
    const materialBase = await renderer.renderMapPixels(material, 'baseColor', 2, null)
    expect(materialBase).toEqual(directBase)
    const directHeight = await renderer.renderMapPixels(direct, 'height', 2, null)
    const materialHeight = await renderer.renderMapPixels(material, 'height', 2, null)
    expect(materialHeight).toEqual(directHeight)
    expect(materialHeight.ok).toBe(true)
    if (materialHeight.ok) {
      expect([...materialHeight.pixels.slice(0, 4)]).toEqual([128, 128, 128, 255])
    }
    renderer.dispose()
  })

  it('uses defaults for missing optional Material Input channels and errors for missing Base Color', async () => {
    vi.stubGlobal('GPUTextureUsage', {
      COPY_SRC: 1,
      COPY_DST: 2,
      TEXTURE_BINDING: 4,
      RENDER_ATTACHMENT: 16,
    })
    vi.stubGlobal('GPUBufferUsage', {
      MAP_READ: 1,
      COPY_DST: 8,
      UNIFORM: 64,
    })
    vi.stubGlobal('GPUMapMode', { READ: 1, WRITE: 2 })

    const graph = project(
      [
        {
          id: 'mat',
          type: 'material',
          x: 0,
          y: 0,
          params: { folder: '/rocks' },
        },
        node('out', 'material-output'),
      ],
      [connect('c1', 'mat', 'material', 'out', 'material')],
    )
    const workspace = {
      readText: vi.fn(async (path: string) => ({
        path,
        version: 'v1',
        text: JSON.stringify({
          selection: { maps: [{ key: 'Rough', file: 'rough.jpg' }] },
        }),
      })),
      readBinary: vi.fn(async (path: string) => ({
        path,
        version: 'v1',
        bytes: new ArrayBuffer(0),
      })),
    }
    const renderer = await WebGpuExportRenderer.create({ gpu: fakeExportGpu().gpu })
    const missingBase = await renderer.renderMapPixels(graph, 'baseColor', 2, workspace)
    expect(missingBase.ok).toBe(false)
    if (!missingBase.ok) {
      expect(missingBase.error).toMatch(/Base Color \/ Diffuse/)
    }
    const missingOptional = await renderer.renderMapPixels(graph, 'height', 2, workspace)
    expect(missingOptional.ok).toBe(true)
    if (missingOptional.ok) {
      expect([...missingOptional.pixels.slice(0, 4)]).toEqual([128, 128, 128, 255])
    }
    renderer.dispose()
  })

  it('compiles distinct Mix export pipelines when parameters or Factor connectivity change', async () => {
    vi.stubGlobal('GPUTextureUsage', {
      COPY_SRC: 1,
      COPY_DST: 2,
      TEXTURE_BINDING: 4,
      RENDER_ATTACHMENT: 16,
    })
    vi.stubGlobal('GPUBufferUsage', {
      MAP_READ: 1,
      COPY_DST: 8,
      UNIFORM: 64,
    })
    vi.stubGlobal('GPUMapMode', { READ: 1, WRITE: 2 })

    const fake = fakeExportGpu()
    const renderer = await WebGpuExportRenderer.create({ gpu: fake.gpu })
    const mixGraph = (blendType: string, factorConnected: boolean) =>
      project(
        [
          node('grad', 'gradient'),
          node('ramp', 'color-ramp'),
          node('mix', 'mix', { blendType }),
          node('out', 'material-output'),
        ],
        [
          connect('c1', 'grad', 'out', 'ramp', 'in'),
          connect('c2', 'ramp', 'out', 'mix', 'a'),
          connect('c3', 'ramp', 'out', 'mix', 'b'),
          ...(factorConnected ? [connect('c4', 'grad', 'out', 'mix', 'factor')] : []),
          connect('c5', 'mix', 'out', 'out', 'baseColor'),
        ],
      )

    const first = await renderer.renderMapPixels(mixGraph('multiply', false), 'baseColor', 2, null)
    expect(first.ok).toBe(true)
    const pipelinesAfterFirst = fake.device.createRenderPipelineAsync.mock.calls.length
    const modulesAfterFirst = fake.shaderModules.length
    expect(fake.shaderModules.some((code) => code.includes('mix(a, a * b, k)'))).toBe(true)

    const changed = await renderer.renderMapPixels(mixGraph('screen', false), 'baseColor', 2, null)
    expect(changed.ok).toBe(true)
    expect(fake.device.createRenderPipelineAsync).toHaveBeenCalledTimes(pipelinesAfterFirst + 1)
    expect(fake.shaderModules.length).toBe(modulesAfterFirst + 1)
    expect(fake.shaderModules.slice(modulesAfterFirst)).toEqual([
      expect.stringContaining('let screened ='),
    ])

    const connected = await renderer.renderMapPixels(mixGraph('screen', true), 'baseColor', 2, null)
    expect(connected.ok).toBe(true)
    expect(fake.device.createRenderPipelineAsync).toHaveBeenCalledTimes(pipelinesAfterFirst + 2)
    expect(fake.shaderModules.length).toBe(modulesAfterFirst + 2)
    expect(fake.shaderModules.slice(modulesAfterFirst + 1)).toEqual([
      expect.stringContaining('let factor = textureSampleLevel(tex2, samp, uv, 0.0).r;'),
    ])
    renderer.dispose()
  })

  it('exports Base Color pixels for a Color Mix with two Material Input Diffuse maps and either Factor state using explicit layouts', async () => {
    vi.stubGlobal('GPUTextureUsage', {
      COPY_SRC: 1,
      COPY_DST: 2,
      TEXTURE_BINDING: 4,
      RENDER_ATTACHMENT: 16,
    })
    vi.stubGlobal('GPUBufferUsage', {
      MAP_READ: 1,
      COPY_DST: 8,
      UNIFORM: 64,
    })
    vi.stubGlobal('GPUMapMode', { READ: 1, WRITE: 2 })
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => ({ width: 2, height: 2, close: vi.fn() })),
    )

    const fake = fakeExportGpu()
    const renderer = await WebGpuExportRenderer.create({ gpu: fake.gpu })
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
    const mixGraph = (factorConnected: boolean) =>
      project(
        [
          node('mat-a', 'material', { folder: '/rocks' }),
          node('mat-b', 'material', { folder: '/sand' }),
          node('factor-src', 'gradient', { angle: 0, scale: 1 }),
          node('mix', 'mix', { dataType: 'color', blendType: 'multiply' }),
          node('out', 'material-output'),
        ],
        [
          connect('c1', 'mat-a', 'diffuse', 'mix', 'a'),
          connect('c2', 'mat-b', 'diffuse', 'mix', 'b'),
          ...(factorConnected ? [connect('c3', 'factor-src', 'out', 'mix', 'factor')] : []),
          connect('c4', 'mix', 'out', 'out', 'baseColor'),
        ],
      )

    const unconnected = await renderer.renderMapPixels(mixGraph(false), 'baseColor', 2, workspace)
    expect(unconnected.ok).toBe(true)
    if (unconnected.ok) expect([...unconnected.pixels.slice(0, 4)]).toEqual([77, 77, 77, 77])
    const connected = await renderer.renderMapPixels(mixGraph(true), 'baseColor', 2, workspace)
    expect(connected.ok).toBe(true)
    if (connected.ok) expect([...connected.pixels.slice(0, 4)]).toEqual([77, 77, 77, 77])

    const mixPipelines = fake.device.createRenderPipelineAsync.mock.calls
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
})
