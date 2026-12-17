import type { MapPixelRenderResult } from '../export/exportMaterial'
import { DEFAULT_MAP_RGBA, type PbrMap } from '../graph/catalog'
import type { MaterialProject } from '../graph/types'
import { buildPreviewPlan, type PreviewPlan, type PreviewStep } from './graphPlan'
import { generateNodeShader, generateSourceShader, type GeneratedNodeShader } from './shaderGen'
import {
  imageMimeType,
  isMaterialOutputPort,
  joinWorkspacePath,
  parseMaterialMetadataText,
  resolveMaterialOutput,
  type ImageChannel,
  type PreviewWorkspaceReader,
  type ResolvedImageSource,
} from './workspaceSources'

export interface WebGpuExportRendererOptions {
  /** Injectable for tests; defaults to the global navigator.gpu. */
  gpu?: GPU | null
}

interface TextureResource {
  texture: GPUTexture
  view: GPUTextureView
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function defaultGpu(): GPU | null {
  if (typeof navigator === 'undefined') return null
  return (navigator as Navigator & { gpu?: GPU }).gpu ?? null
}

export function createDefaultMapPixels(
  map: PbrMap,
  resolution: number,
): Uint8ClampedArray {
  const [r, g, b, a] = DEFAULT_MAP_RGBA[map]
  const pixels = new Uint8ClampedArray(resolution * resolution * 4)
  for (let index = 0; index < pixels.length; index += 4) {
    pixels[index] = r
    pixels[index + 1] = g
    pixels[index + 2] = b
    pixels[index + 3] = a
  }
  return pixels
}

export function packAlignedRows(
  mapped: Uint8Array,
  width: number,
  height: number,
  alignedBytesPerRow: number,
): Uint8ClampedArray {
  const rowBytes = width * 4
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    const sourceStart = y * alignedBytesPerRow
    pixels.set(mapped.subarray(sourceStart, sourceStart + rowBytes), y * rowBytes)
  }
  return pixels
}

export class WebGpuExportRenderer {
  private readonly sampler: GPUSampler
  private readonly fallbackTexture: GPUTexture
  private readonly fallbackView: GPUTextureView
  private readonly pipelines = new Map<string, Promise<GPURenderPipeline>>()
  private readonly sourcePipelines = new Map<string, Promise<GPURenderPipeline>>()
  private textures = new Map<string, TextureResource>()
  private sourceTextures = new Map<string, TextureResource>()
  private transientBuffers: GPUBuffer[] = []
  private disposed = false
  private queue: Promise<unknown> = Promise.resolve()

  private constructor(private readonly device: GPUDevice) {
    this.sampler = device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
    })
    this.fallbackTexture = device.createTexture({
      size: [1, 1, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    })
    device.queue.writeTexture(
      { texture: this.fallbackTexture },
      new Uint8Array([255, 255, 255, 255]),
      { bytesPerRow: 4, rowsPerImage: 1 },
      { width: 1, height: 1, depthOrArrayLayers: 1 },
    )
    this.fallbackView = this.fallbackTexture.createView()
  }

  static async create(
    options: WebGpuExportRendererOptions = {},
  ): Promise<WebGpuExportRenderer> {
    const gpu = options.gpu !== undefined ? options.gpu : defaultGpu()
    if (!gpu) {
      throw new Error(
        'WebGPU is not available in this browser. Use a WebGPU-capable browser (Chrome or Edge) and enable hardware acceleration. Exo Material does not fall back to WebGL.',
      )
    }
    let adapter: GPUAdapter | null
    try {
      adapter = await gpu.requestAdapter()
    } catch (error) {
      throw new Error(`WebGPU adapter request failed: ${messageOf(error)}.`, { cause: error })
    }
    if (!adapter) {
      throw new Error(
        'No WebGPU adapter is available. Check that hardware acceleration and WebGPU are enabled in the browser.',
      )
    }
    let device: GPUDevice
    try {
      device = await adapter.requestDevice()
    } catch (error) {
      throw new Error(`WebGPU device request failed: ${messageOf(error)}.`, { cause: error })
    }
    try {
      return new WebGpuExportRenderer(device)
    } catch (error) {
      device.destroy?.()
      throw new Error(`WebGPU export renderer creation failed: ${messageOf(error)}.`, {
        cause: error,
      })
    }
  }

  renderMapPixels(
    project: MaterialProject,
    map: PbrMap,
    resolution: number,
    workspace: PreviewWorkspaceReader | null = null,
  ): Promise<MapPixelRenderResult> {
    const run = this.queue.then(() =>
      this.doRender(project, map, resolution, workspace),
    )
    this.queue = run.catch(() => undefined)
    return run
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.destroyTransient()
    try {
      this.fallbackTexture.destroy()
    } catch {
      // Ignore cleanup errors after device loss.
    }
    try {
      this.device.destroy?.()
    } catch {
      // Ignore cleanup errors after device loss.
    }
    this.pipelines.clear()
    this.sourcePipelines.clear()
  }

  private async doRender(
    project: MaterialProject,
    map: PbrMap,
    resolution: number,
    workspace: PreviewWorkspaceReader | null,
  ): Promise<MapPixelRenderResult> {
    if (this.disposed) return { ok: false, error: 'Export renderer was disposed.' }
    const planResult = buildPreviewPlan(project, map, resolution)
    if (!planResult.ok) return { ok: false, error: planResult.error }
    if (!planResult.plan.outputTextureKey) {
      return {
        ok: true,
        width: resolution,
        height: resolution,
        pixels: createDefaultMapPixels(map, resolution),
      }
    }
    try {
      const pixels = await this.renderPlan(planResult.plan, workspace)
      return { ok: true, width: resolution, height: resolution, pixels }
    } catch (error) {
      return { ok: false, error: `Map export render failed: ${messageOf(error)}` }
    }
  }

  private async renderPlan(
    plan: PreviewPlan,
    workspace: PreviewWorkspaceReader | null,
  ): Promise<Uint8ClampedArray> {
    this.destroyTransient()
    const size = plan.resolution
    const encoder = this.device.createCommandEncoder()
    for (const step of plan.steps) {
      await this.renderStep(encoder, step, workspace)
    }
    const output = plan.outputTextureKey
      ? this.textures.get(plan.outputTextureKey)
      : undefined
    if (!output) throw new Error('Export output texture was not produced.')

    const alignedBytesPerRow = Math.ceil((size * 4) / 256) * 256
    const readBuffer = this.device.createBuffer({
      size: alignedBytesPerRow * size,
      usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
    })
    this.transientBuffers.push(readBuffer)
    encoder.copyTextureToBuffer(
      { texture: output.texture },
      { buffer: readBuffer, bytesPerRow: alignedBytesPerRow, rowsPerImage: size },
      { width: size, height: size, depthOrArrayLayers: 1 },
    )
    this.device.queue.submit([encoder.finish()])
    await readBuffer.mapAsync(GPUMapMode.READ)
    const mapped = new Uint8Array(readBuffer.getMappedRange())
    const pixels = packAlignedRows(mapped, size, size, alignedBytesPerRow)
    readBuffer.unmap()
    return pixels
  }

  private async renderStep(
    encoder: GPUCommandEncoder,
    step: PreviewStep,
    workspace: PreviewWorkspaceReader | null,
  ): Promise<void> {
    if (step.nodeType === 'image' || step.nodeType === 'material') {
      const source = await this.resolveStepSource(step, workspace)
      const sourceTexture = await this.loadSourceTexture(source.path, workspace)
      const target = this.createOutputTexture(step)
      const pipeline = await this.getSourcePipeline(source.channel)
      const bindGroup = this.device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: this.sampler },
          { binding: 1, resource: sourceTexture.view },
        ],
      })
      this.encodeFullscreenPass(encoder, target.view, pipeline, bindGroup)
      return
    }

    const shader = generateNodeShader(step)
    const pipeline = await this.getPipeline(step, shader)
    const target = this.createOutputTexture(step)
    const uniformBuffer = this.device.createBuffer({
      size: shader.uniforms.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
    this.transientBuffers.push(uniformBuffer)
    this.device.queue.writeBuffer(
      uniformBuffer,
      0,
      shader.uniforms as Float32Array<ArrayBuffer>,
    )
    const entries: GPUBindGroupEntry[] = [{ binding: 0, resource: { buffer: uniformBuffer } }]
    if (shader.inputs.length > 0) {
      entries.push({ binding: 1, resource: this.sampler })
      shader.inputs.forEach((input, index) => {
        const source = input.textureKey ? this.textures.get(input.textureKey) : undefined
        entries.push({
          binding: index + 2,
          resource: source ? source.view : this.fallbackView,
        })
      })
    }
    const bindGroup = this.device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries,
    })
    this.encodeFullscreenPass(encoder, target.view, pipeline, bindGroup)
  }

  private encodeFullscreenPass(
    encoder: GPUCommandEncoder,
    view: GPUTextureView,
    pipeline: GPURenderPipeline,
    bindGroup: GPUBindGroup,
  ): void {
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view,
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
    })
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, bindGroup)
    pass.draw(3)
    pass.end()
  }

  private createOutputTexture(step: PreviewStep): TextureResource {
    const texture = this.device.createTexture({
      size: [step.resolution, step.resolution, 1],
      format: 'rgba8unorm',
      usage:
        GPUTextureUsage.RENDER_ATTACHMENT |
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_SRC,
    })
    const resource: TextureResource = { texture, view: texture.createView() }
    this.textures.set(`${step.nodeId}:${step.portId}`, resource)
    return resource
  }

  private async resolveStepSource(
    step: PreviewStep,
    workspace: PreviewWorkspaceReader | null,
  ): Promise<ResolvedImageSource> {
    if (step.nodeType === 'image') {
      const path = typeof step.params.path === 'string' ? step.params.path.trim() : ''
      if (!path) throw new Error(`Image Input node "${step.nodeId}" has an empty image path.`)
      return { path }
    }
    if (step.nodeType === 'material') {
      if (!workspace) throw new Error('Workspace reader is unavailable for Material Input nodes.')
      const folder = typeof step.params.folder === 'string' ? step.params.folder.trim() : ''
      if (!folder) {
        throw new Error(`Material Input node "${step.nodeId}" has an empty material folder path.`)
      }
      const outputPort = step.portId
      if (!isMaterialOutputPort(outputPort)) {
        throw new Error(
          `Material Input node "${step.nodeId}" has an unknown output port "${outputPort}".`,
        )
      }
      const metadataPath = joinWorkspacePath(folder, 'metadata.json')
      let text: string
      try {
        text = (await workspace.readText(metadataPath)).text
      } catch (error) {
        throw new Error(`Could not read "${metadataPath}": ${messageOf(error)}`, { cause: error })
      }
      const parsed = parseMaterialMetadataText(text)
      if (!parsed.ok) {
        throw new Error(`Material Input node "${step.nodeId}": ${parsed.error}`)
      }
      const resolved = resolveMaterialOutput(parsed.metadata, folder, outputPort)
      if (!resolved.ok) {
        throw new Error(`Material Input node "${step.nodeId}": ${resolved.error}`)
      }
      return resolved.source
    }
    throw new Error(`Node type "${step.nodeType}" is not a workspace source.`)
  }

  private async loadSourceTexture(
    path: string,
    workspace: PreviewWorkspaceReader | null,
  ): Promise<TextureResource> {
    const cached = this.sourceTextures.get(path)
    if (cached) return cached
    if (!workspace) throw new Error('Workspace reader is unavailable for image sources.')
    let bytes: ArrayBuffer
    try {
      bytes = (await workspace.readBinary(path)).bytes
    } catch (error) {
      throw new Error(`Could not read image "${path}": ${messageOf(error)}`, { cause: error })
    }
    const mime = imageMimeType(path)
    if (!mime) throw new Error(`Unsupported image format for "${path}".`)
    let bitmap: ImageBitmap
    try {
      bitmap = await createImageBitmap(new Blob([bytes], { type: mime }))
    } catch (error) {
      throw new Error(`Could not decode image "${path}": ${messageOf(error)}`, { cause: error })
    }
    try {
      const texture = this.device.createTexture({
        size: [bitmap.width, bitmap.height, 1],
        format: 'rgba8unorm',
        usage:
          GPUTextureUsage.TEXTURE_BINDING |
          GPUTextureUsage.COPY_DST |
          GPUTextureUsage.RENDER_ATTACHMENT,
      })
      this.device.queue.copyExternalImageToTexture(
        { source: bitmap },
        { texture },
        [bitmap.width, bitmap.height],
      )
      const resource: TextureResource = { texture, view: texture.createView() }
      this.sourceTextures.set(path, resource)
      return resource
    } catch (error) {
      throw new Error(`Could not upload image "${path}" to WebGPU: ${messageOf(error)}`, {
        cause: error,
      })
    } finally {
      bitmap.close?.()
    }
  }

  private getPipeline(
    step: PreviewStep,
    shader: GeneratedNodeShader,
  ): Promise<GPURenderPipeline> {
    const key = `${step.nodeType}:${step.portId}:${shader.inputs.length}`
    const cached = this.pipelines.get(key)
    if (cached) return cached
    const created = (async () => {
      try {
        const module = this.device.createShaderModule({ code: shader.code })
        return await this.device.createRenderPipelineAsync({
          layout: 'auto',
          vertex: { module, entryPoint: 'vs' },
          fragment: {
            module,
            entryPoint: 'fs',
            targets: [{ format: 'rgba8unorm' }],
          },
          primitive: { topology: 'triangle-list' },
        })
      } catch (error) {
        this.pipelines.delete(key)
        throw new Error(`Shader pipeline failed for ${step.nodeType}: ${messageOf(error)}`, {
          cause: error,
        })
      }
    })()
    this.pipelines.set(key, created)
    return created
  }

  private getSourcePipeline(channel?: ImageChannel): Promise<GPURenderPipeline> {
    const key = channel ?? 'copy'
    const cached = this.sourcePipelines.get(key)
    if (cached) return cached
    const created = (async () => {
      try {
        const module = this.device.createShaderModule({ code: generateSourceShader(channel) })
        return await this.device.createRenderPipelineAsync({
          layout: 'auto',
          vertex: { module, entryPoint: 'vs' },
          fragment: {
            module,
            entryPoint: 'fs',
            targets: [{ format: 'rgba8unorm' }],
          },
          primitive: { topology: 'triangle-list' },
        })
      } catch (error) {
        this.sourcePipelines.delete(key)
        throw new Error(`Source shader pipeline failed: ${messageOf(error)}`, { cause: error })
      }
    })()
    this.sourcePipelines.set(key, created)
    return created
  }

  private destroyTransient(): void {
    for (const resource of this.textures.values()) {
      try {
        resource.texture.destroy()
      } catch {
        // Ignore cleanup errors.
      }
    }
    this.textures = new Map()
    for (const resource of this.sourceTextures.values()) {
      try {
        resource.texture.destroy()
      } catch {
        // Ignore cleanup errors.
      }
    }
    this.sourceTextures = new Map()
    for (const buffer of this.transientBuffers) {
      try {
        buffer.destroy()
      } catch {
        // Ignore cleanup errors.
      }
    }
    this.transientBuffers = []
  }
}
