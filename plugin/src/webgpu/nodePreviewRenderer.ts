import type { MaterialProject } from '../graph/types'
import type { PreviewStep } from './graphPlan'
import { composeNodePreviewImages } from './nodePreviewComposite'
import { NODE_PREVIEW_SIZE, buildNodePreviewPlan } from './nodePreviewPlan'
import { generateNodeShader, generateSourceShader } from './shaderGen'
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

export interface NodePreviewImage {
  width: number
  height: number
  pixels: Uint8ClampedArray
}

export type NodePreviewRenderResult =
  | { ok: true; image: NodePreviewImage }
  | { ok: false; error: string }

export interface NodePreviewEngine {
  renderNodePreview(
    project: MaterialProject,
    nodeId: string,
    workspace?: PreviewWorkspaceReader | null,
  ): Promise<NodePreviewRenderResult>
  dispose(): void
}

export interface NodePreviewRendererOptions {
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

function destroySafely(resource: { destroy?: () => void } | null | undefined): void {
  try {
    resource?.destroy?.()
  } catch {
    // Ignore cleanup errors after device loss.
  }
}

function packAlignedRows(
  mapped: Uint8Array,
  width: number,
  height: number,
  bytesPerRow: number,
): Uint8ClampedArray {
  const packed = new Uint8ClampedArray(width * height * 4)
  const rowBytes = width * 4
  for (let y = 0; y < height; y += 1) {
    packed.set(mapped.subarray(y * bytesPerRow, y * bytesPerRow + rowBytes), y * rowBytes)
  }
  return packed
}

export class NodePreviewRenderer implements NodePreviewEngine {
  private readonly gpu: GPU | null
  private device: GPUDevice | null = null
  private initialization: Promise<GPUDevice> | null = null
  private sampler: GPUSampler | null = null
  private fallbackTexture: GPUTexture | null = null
  private fallbackView: GPUTextureView | null = null
  private readonly sourceTextures = new Map<string, TextureResource>()
  private readonly pipelines = new Map<string, Promise<GPURenderPipeline>>()
  private readonly sourcePipelines = new Map<string, Promise<GPURenderPipeline>>()
  private disposed = false
  private deviceLost = false

  constructor(options: NodePreviewRendererOptions = {}) {
    this.gpu = options.gpu !== undefined ? options.gpu : defaultGpu()
  }

  async renderNodePreview(
    project: MaterialProject,
    nodeId: string,
    workspace: PreviewWorkspaceReader | null = null,
  ): Promise<NodePreviewRenderResult> {
    if (this.disposed) {
      return { ok: false, error: 'Node preview renderer was disposed.' }
    }
    if (this.deviceLost) {
      return { ok: false, error: 'Node preview WebGPU device was lost.' }
    }
    const plan = buildNodePreviewPlan(project, nodeId, NODE_PREVIEW_SIZE)
    if (!plan.ok) return { ok: false, error: plan.error }
    try {
      await this.ensureReady()
      const image = await this.renderPlan(plan, workspace)
      return { ok: true, image }
    } catch (error) {
      return { ok: false, error: `Node preview render failed: ${messageOf(error)}` }
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (const resource of this.sourceTextures.values()) destroySafely(resource.texture)
    this.sourceTextures.clear()
    destroySafely(this.fallbackTexture)
    this.fallbackTexture = null
    this.fallbackView = null
    this.sampler = null
    this.pipelines.clear()
    this.sourcePipelines.clear()
    if (this.device) {
      destroySafely(this.device)
      this.device = null
    }
    this.initialization = null
  }

  private async ensureReady(): Promise<void> {
    if (this.disposed) throw new Error('Node preview renderer was disposed.')
    if (this.device) return
    if (!this.initialization) this.initialization = this.initialize()
    const device = await this.initialization
    if (this.disposed) {
      destroySafely(device)
      throw new Error('Node preview renderer was disposed.')
    }
    this.device = device
  }

  private async initialize(): Promise<GPUDevice> {
    if (!this.gpu) {
      throw new Error(
        'WebGPU is not available for node previews. Exo Material does not fall back to WebGL.',
      )
    }
    let adapter: GPUAdapter | null
    try {
      adapter = await this.gpu.requestAdapter()
    } catch (error) {
      throw new Error(`WebGPU adapter request failed: ${messageOf(error)}.`, { cause: error })
    }
    if (!adapter) {
      throw new Error('No WebGPU adapter is available for node previews.')
    }
    let device: GPUDevice
    try {
      device = await adapter.requestDevice()
    } catch (error) {
      throw new Error(`WebGPU device request failed: ${messageOf(error)}.`, { cause: error })
    }
    if (this.disposed) {
      destroySafely(device)
      throw new Error('Node preview renderer was disposed.')
    }
    const lost = (device as { lost?: Promise<unknown> }).lost
    if (lost && typeof lost.then === 'function') {
      void lost.then(
        () => {
          this.deviceLost = true
        },
        () => {
          this.deviceLost = true
        },
      )
    }
    this.sampler = device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      addressModeU: 'clamp-to-edge',
      addressModeV: 'clamp-to-edge',
    })
    const fallbackTexture = device.createTexture({
      size: [1, 1, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    })
    device.queue.writeTexture(
      { texture: fallbackTexture },
      new Uint8Array([255, 255, 255, 255]),
      { bytesPerRow: 4, rowsPerImage: 1 },
      { width: 1, height: 1, depthOrArrayLayers: 1 },
    )
    this.fallbackTexture = fallbackTexture
    this.fallbackView = fallbackTexture.createView()
    return device
  }

  private async renderPlan(
    plan: Extract<ReturnType<typeof buildNodePreviewPlan>, { ok: true }>,
    workspace: PreviewWorkspaceReader | null,
  ): Promise<NodePreviewImage> {
    const device = this.device
    if (!device || this.disposed) throw new Error('Node preview renderer was disposed.')
    if (this.deviceLost) throw new Error('Node preview WebGPU device was lost.')
    if (!this.sampler || !this.fallbackView) {
      throw new Error('Node preview renderer resources are unavailable.')
    }
    const sampler = this.sampler
    const fallbackView = this.fallbackView
    const stepTextures = new Map<string, TextureResource>()
    const transientBuffers: GPUBuffer[] = []
    try {
      const renderEncoder = device.createCommandEncoder()
      for (const step of plan.steps) {
        await this.renderStep(
          device,
          renderEncoder,
          step,
          plan.resolution,
          workspace,
          stepTextures,
          transientBuffers,
          sampler,
          fallbackView,
        )
      }
      device.queue.submit([renderEncoder.finish()])

      const size = plan.resolution
      const bytesPerRow = Math.ceil((size * 4) / 256) * 256
      const outputBuffers: GPUBuffer[] = []
      const copyEncoder = device.createCommandEncoder()
      for (const output of plan.outputs) {
        const texture = stepTextures.get(output.textureKey)
        if (!texture) throw new Error('Node preview output texture was not produced.')
        const buffer = device.createBuffer({
          size: bytesPerRow * size,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        })
        transientBuffers.push(buffer)
        outputBuffers.push(buffer)
        copyEncoder.copyTextureToBuffer(
          { texture: texture.texture },
          { buffer, bytesPerRow, rowsPerImage: size },
          { width: size, height: size, depthOrArrayLayers: 1 },
        )
      }
      device.queue.submit([copyEncoder.finish()])

      const images: Uint8ClampedArray[] = []
      for (const buffer of outputBuffers) {
        await buffer.mapAsync(GPUMapMode.READ)
        try {
          const mapped = new Uint8Array(buffer.getMappedRange())
          images.push(packAlignedRows(mapped, size, size, bytesPerRow))
        } finally {
          buffer.unmap()
        }
      }
      const pixels = composeNodePreviewImages(images, size)
      return { width: size, height: size, pixels }
    } finally {
      for (const resource of stepTextures.values()) destroySafely(resource.texture)
      for (const buffer of transientBuffers) destroySafely(buffer)
    }
  }

  private async renderStep(
    device: GPUDevice,
    encoder: GPUCommandEncoder,
    step: PreviewStep,
    resolution: number,
    workspace: PreviewWorkspaceReader | null,
    stepTextures: Map<string, TextureResource>,
    transientBuffers: GPUBuffer[],
    sampler: GPUSampler,
    fallbackView: GPUTextureView,
  ): Promise<void> {
    if (step.nodeType === 'image' || step.nodeType === 'material') {
      const source = await this.resolveStepSource(step, workspace)
      const sourceTexture = await this.loadSourceTexture(device, source.path, workspace)
      const target = this.createStepTexture(
        device,
        step.resolution || resolution,
        step,
        stepTextures,
      )
      const pipeline = await this.getSourcePipeline(device, source.channel)
      const bindGroup = device.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: sampler },
          { binding: 1, resource: sourceTexture.view },
        ],
      })
      this.encodeFullscreenPass(encoder, target.view, pipeline, bindGroup)
      return
    }

    const shader = generateNodeShader(step)
    const pipeline = await this.getPipeline(device, step, shader)
    const target = this.createStepTexture(
      device,
      step.resolution || resolution,
      step,
      stepTextures,
    )
    const uniformBuffer = device.createBuffer({
      size: shader.uniforms.byteLength,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
    transientBuffers.push(uniformBuffer)
    device.queue.writeBuffer(uniformBuffer, 0, shader.uniforms as Float32Array<ArrayBuffer>)
    const entries: GPUBindGroupEntry[] = [
      { binding: 0, resource: { buffer: uniformBuffer } },
    ]
    if (shader.inputs.length > 0) {
      entries.push({ binding: 1, resource: sampler })
      shader.inputs.forEach((input, index) => {
        const source = input.textureKey ? stepTextures.get(input.textureKey) : undefined
        entries.push({
          binding: index + 2,
          resource: source ? source.view : fallbackView,
        })
      })
    }
    const bindGroup = device.createBindGroup({
      layout: pipeline.getBindGroupLayout(0),
      entries,
    })
    this.encodeFullscreenPass(encoder, target.view, pipeline, bindGroup)
  }

  private createStepTexture(
    device: GPUDevice,
    size: number,
    step: PreviewStep,
    stepTextures: Map<string, TextureResource>,
  ): TextureResource {
    const texture = device.createTexture({
      size: [size, size, 1],
      format: 'rgba8unorm',
      usage:
        GPUTextureUsage.RENDER_ATTACHMENT |
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_SRC,
    })
    const resource: TextureResource = { texture, view: texture.createView() }
    stepTextures.set(`${step.nodeId}:${step.portId}`, resource)
    return resource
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
    device: GPUDevice,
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
      const texture = device.createTexture({
        size: [bitmap.width, bitmap.height, 1],
        format: 'rgba8unorm',
        usage:
          GPUTextureUsage.TEXTURE_BINDING |
          GPUTextureUsage.COPY_DST |
          GPUTextureUsage.RENDER_ATTACHMENT,
      })
      device.queue.copyExternalImageToTexture(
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
    device: GPUDevice,
    step: PreviewStep,
    shader: ReturnType<typeof generateNodeShader>,
  ): Promise<GPURenderPipeline> {
    const key = `${step.nodeType}:${step.portId}:${shader.inputs.length}`
    const cached = this.pipelines.get(key)
    if (cached) return cached
    const created = (async () => {
      try {
        const module = device.createShaderModule({ code: shader.code })
        return await device.createRenderPipelineAsync({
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

  private getSourcePipeline(
    device: GPUDevice,
    channel?: ImageChannel,
  ): Promise<GPURenderPipeline> {
    const key = channel ?? 'copy'
    const cached = this.sourcePipelines.get(key)
    if (cached) return cached
    const created = (async () => {
      try {
        const module = device.createShaderModule({ code: generateSourceShader(channel) })
        return await device.createRenderPipelineAsync({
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
}
