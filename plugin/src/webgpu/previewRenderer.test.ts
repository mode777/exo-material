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
globals.GPUShaderStage = { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 }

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

function fakePreviewGpu() {
  const writeTexture = vi.fn()
  const submit = vi.fn()
  const createBindGroup = vi.fn((descriptor: { layout?: unknown; entries?: Array<{ binding: number }> }) =>
    createFakeBindGroup(descriptor),
  )
  const shaderModules: string[] = []
  const createRenderPipelineAsync = vi.fn(async (descriptor: FakeRenderPipelineDescriptor) =>
    createFakePipeline(descriptor),
  )
  const device = {
    createBuffer: vi.fn((descriptor: unknown) => ({ descriptor, destroy: vi.fn() })),
    createSampler: vi.fn(() => ({})),
    createTexture: vi.fn(() => ({
      createView: vi.fn(() => ({})),
      destroy: vi.fn(),
    })),
    queue: {
      writeTexture,
      writeBuffer: vi.fn(),
      submit,
      copyExternalImageToTexture: vi.fn(),
    },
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
    createRenderPipelineAsync,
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
  return {
    canvas,
    gpu,
    device,
    writeTexture,
    submit,
    createBindGroup,
    shaderModules,
    createRenderPipelineAsync,
  }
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
    const { canvas, gpu, writeTexture, submit, createBindGroup } = fakePreviewGpu()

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

  it('reuses preview pipelines for identical Mix shaders and compiles changed Mix variants', async () => {
    vi.stubGlobal('GPUTextureUsage', {
      TEXTURE_BINDING: 1,
      COPY_DST: 2,
      RENDER_ATTACHMENT: 4,
    })
    const { canvas, gpu, shaderModules, createRenderPipelineAsync } = fakePreviewGpu()
    const renderer = await WebGpuPreviewRenderer.create(canvas, { gpu })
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
          params: { dataType: 'color', blendType, clampFactor: 'on', clampResult: 'off' },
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
      exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
    })

    const first = await renderer.renderProject(mixProject('multiply', false), 'baseColor')
    expect(first).toEqual({ ok: true })
    const pipelinesAfterFirst = createRenderPipelineAsync.mock.calls.length
    const modulesAfterFirst = shaderModules.length
    expect(shaderModules.some((code) => code.includes('mix(a, a * b, k)'))).toBe(true)

    const repeat = await renderer.renderProject(mixProject('multiply', false), 'baseColor')
    expect(repeat).toEqual({ ok: true })
    expect(createRenderPipelineAsync).toHaveBeenCalledTimes(pipelinesAfterFirst)
    expect(shaderModules.length).toBe(modulesAfterFirst)

    const changed = await renderer.renderProject(mixProject('screen', false), 'baseColor')
    expect(changed).toEqual({ ok: true })
    expect(createRenderPipelineAsync).toHaveBeenCalledTimes(pipelinesAfterFirst + 1)
    expect(shaderModules.slice(modulesAfterFirst)).toEqual([
      expect.stringContaining('let screened ='),
    ])

    const connected = await renderer.renderProject(mixProject('screen', true), 'baseColor')
    expect(connected).toEqual({ ok: true })
    expect(createRenderPipelineAsync).toHaveBeenCalledTimes(pipelinesAfterFirst + 2)
    expect(shaderModules.slice(modulesAfterFirst + 1)).toEqual([
      expect.stringContaining('let factor = textureSampleLevel(tex2, samp, uv, 0.0).r;'),
    ])
    renderer.dispose()
  })

  it('renders a Color Mix with two Material Input Diffuse maps and unconnected or connected Factor using explicit layouts', async () => {
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => ({ width: 2, height: 2, close: vi.fn() })),
    )
    const { canvas, gpu, createRenderPipelineAsync } = fakePreviewGpu()
    const renderer = await WebGpuPreviewRenderer.create(canvas, { gpu })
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
      exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
    })

    await expect(
      renderer.renderProject(mixProject(false), 'baseColor', workspace),
    ).resolves.toEqual({ ok: true })
    await expect(
      renderer.renderProject(mixProject(true), 'baseColor', workspace),
    ).resolves.toEqual({ ok: true })

    const mixPipelines = createRenderPipelineAsync.mock.calls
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

  it('renders Channel Split and Channel Merge nodes with unused params through explicit layouts', async () => {
    const { canvas, gpu, createRenderPipelineAsync } = fakePreviewGpu()
    const renderer = await WebGpuPreviewRenderer.create(canvas, { gpu })
    const project: MaterialProject = {
      schemaVersion: 1,
      nodes: [
        { id: 'grad', type: 'gradient', x: 0, y: 0, params: { angle: 0, scale: 1 } },
        {
          id: 'ramp',
          type: 'color-ramp',
          x: 100,
          y: 0,
          params: { low: '#000000', high: '#ffffff', midpoint: 0.5 },
        },
        { id: 'split', type: 'channel-split', x: 200, y: 0, params: {} },
        { id: 'merge', type: 'channel-merge', x: 300, y: 0, params: {} },
        { id: 'out', type: 'material-output', x: 400, y: 0, params: {} },
      ],
      connections: [
        { id: 'c1', from: { nodeId: 'grad', portId: 'out' }, to: { nodeId: 'ramp', portId: 'in' } },
        { id: 'c2', from: { nodeId: 'ramp', portId: 'out' }, to: { nodeId: 'split', portId: 'in' } },
        { id: 'c3', from: { nodeId: 'split', portId: 'r' }, to: { nodeId: 'merge', portId: 'r' } },
        { id: 'c4', from: { nodeId: 'split', portId: 'g' }, to: { nodeId: 'merge', portId: 'g' } },
        { id: 'c5', from: { nodeId: 'split', portId: 'b' }, to: { nodeId: 'merge', portId: 'b' } },
        { id: 'c6', from: { nodeId: 'split', portId: 'a' }, to: { nodeId: 'merge', portId: 'a' } },
        {
          id: 'c7',
          from: { nodeId: 'merge', portId: 'out' },
          to: { nodeId: 'out', portId: 'baseColor' },
        },
      ],
      exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
    }

    await expect(renderer.renderProject(project, 'baseColor')).resolves.toEqual({ ok: true })
    const nodePipelines = createRenderPipelineAsync.mock.calls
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
})
