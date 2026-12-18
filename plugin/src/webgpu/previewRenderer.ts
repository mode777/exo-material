import { getRegisteredOutputSlots, findOutputSlot } from '../framework/outputNode'
import type { PbrMap } from '../graph/catalog'
import type { MaterialProject } from '../graph/types'
import {
  buildPreviewPlan,
  PREVIEW_SIZE,
  stepTextureKey,
  type PreviewPlan,
  type PreviewStep,
} from './graphPlan'
import {
  resolveStepImageSource,
  type MaterialSourceCache,
} from './materialStepSource'
import {
  createNodeShaderPipelineLayout,
  generateNodeShader,
  generateSourceShader,
  shaderPipelineCacheKey,
  type GeneratedNodeShader,
} from './shaderGen'
import {
  imageMimeType,
  type ImageChannel,
  type PreviewWorkspaceReader,
} from './workspaceSources'

export type PreviewRenderResult = { ok: true } | { ok: false; error: string }

export interface WebGpuPreviewRendererOptions {
  /** Injectable for tests; defaults to the global navigator.gpu. */
  gpu?: GPU | null
}

const BLIT_SHADER = `struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@group(0) @binding(0) var samp: sampler;
@group(0) @binding(1) var tex: texture_2d<f32>;

@vertex
fn vs(@builtin(vertex_index) index: u32) -> VertexOutput {
  var positions = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>(3.0, -1.0),
    vec2<f32>(-1.0, 3.0)
  );
  let p = positions[index];
  var out: VertexOutput;
  out.position = vec4<f32>(p, 0.0, 1.0);
  out.uv = vec2<f32>(p.x * 0.5 + 0.5, 1.0 - (p.y * 0.5 + 0.5));
  return out;
}

@fragment
fn fs(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  return textureSampleLevel(tex, samp, uv, 0.0);
}`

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

export class WebGpuPreviewRenderer {
  private readonly sampler: GPUSampler
  private readonly fallbackTexture: GPUTexture
  private readonly fallbackView: GPUTextureView
  private readonly defaultMapViews = new Map<string, GPUTextureView>()
  private readonly solidTextures: GPUTexture[] = []
  private readonly pipelines = new Map<string, Promise<GPURenderPipeline>>()
  private readonly sourcePipelines = new Map<string, Promise<GPURenderPipeline>>()
  private textures = new Map<string, TextureResource>()
  private sourceTextures = new Map<string, TextureResource>()
  private transientBuffers: GPUBuffer[] = []
  private configuredCanvasSize = PREVIEW_SIZE
  private disposed = false
  private queue: Promise<unknown> = Promise.resolve()

  private constructor(
    private readonly device: GPUDevice,
    private readonly context: GPUCanvasContext,
    private readonly canvas: HTMLCanvasElement,
    private readonly canvasFormat: GPUTextureFormat,
    private readonly blitPipeline: GPURenderPipeline,
  ) {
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
    for (const slot of getRegisteredOutputSlots()) {
      if (!slot.defaultRgba) continue
      this.defaultMapViews.set(slot.id, this.createSolidTexture(slot.defaultRgba).createView())
    }
  }

  static async create(
    canvas: HTMLCanvasElement,
    options: WebGpuPreviewRendererOptions = {},
  ): Promise<WebGpuPreviewRenderer> {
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

    let context: GPUCanvasContext | null
    try {
      context = canvas.getContext('webgpu') as GPUCanvasContext | null
    } catch (error) {
      device.destroy?.()
      throw new Error(`Could not create a WebGPU canvas context: ${messageOf(error)}.`, {
        cause: error,
      })
    }
    if (!context) {
      device.destroy?.()
      throw new Error(
        'Could not create a WebGPU canvas context. The browser may have WebGPU disabled for this frame.',
      )
    }

    const format = gpu.getPreferredCanvasFormat()
    try {
      canvas.width = PREVIEW_SIZE
      canvas.height = PREVIEW_SIZE
      context.configure({ device, format, alphaMode: 'opaque' })
    } catch (error) {
      context.unconfigure?.()
      device.destroy?.()
      throw new Error(`WebGPU canvas configuration failed: ${messageOf(error)}.`, {
        cause: error,
      })
    }

    try {
      const blitModule = device.createShaderModule({ code: BLIT_SHADER })
      const blitPipeline = await device.createRenderPipelineAsync({
        layout: 'auto',
        vertex: { module: blitModule, entryPoint: 'vs' },
        fragment: {
          module: blitModule,
          entryPoint: 'fs',
          targets: [{ format }],
        },
        primitive: { topology: 'triangle-list' },
      })
      return new WebGpuPreviewRenderer(device, context, canvas, format, blitPipeline)
    } catch (error) {
      context.unconfigure?.()
      device.destroy?.()
      throw new Error(`WebGPU preview pipeline creation failed: ${messageOf(error)}.`, {
        cause: error,
      })
    }
  }

  renderProject(
    project: MaterialProject,
    map: PbrMap,
    workspace: PreviewWorkspaceReader | null = null,
  ): Promise<PreviewRenderResult> {
    const run = this.queue.then(() => this.doRender(project, map, workspace))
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
    for (const texture of this.solidTextures) {
      try {
        texture.destroy()
      } catch {
        // Ignore cleanup errors after device loss.
      }
    }
    try {
      this.context.unconfigure?.()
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
    workspace: PreviewWorkspaceReader | null,
  ): Promise<PreviewRenderResult> {
    if (this.disposed) return { ok: false, error: 'Preview renderer was disposed.' }
    const planResult = buildPreviewPlan(project, map, PREVIEW_SIZE)
    if (!planResult.ok) return { ok: false, error: planResult.error }
    try {
      await this.renderPlan(planResult.plan, workspace)
      return { ok: true }
    } catch (error) {
      return { ok: false, error: `Preview render failed: ${messageOf(error)}` }
    }
  }

  private prepareCanvas(size: number): void {
    if (this.canvas.width !== size || this.canvas.height !== size) {
      this.canvas.width = size
      this.canvas.height = size
    }
    if (this.configuredCanvasSize !== size) {
      this.context.configure({
        device: this.device,
        format: this.canvasFormat,
        alphaMode: 'opaque',
      })
      this.configuredCanvasSize = size
    }
  }

  private async renderPlan(
    plan: PreviewPlan,
    workspace: PreviewWorkspaceReader | null,
  ): Promise<void> {
    this.prepareCanvas(PREVIEW_SIZE)
    this.destroyTransient()
    const encoder = this.device.createCommandEncoder()
    const sourceCache: MaterialSourceCache = new Map()
    const missingTextures = new Map<string, string>()
    for (const step of plan.steps) {
      await this.renderStep(encoder, step, workspace, sourceCache, missingTextures)
    }

    const output = plan.outputTextureKey
      ? this.textures.get(plan.outputTextureKey)
      : undefined
    if (plan.outputTextureKey && !output) {
      const missingMessage = missingTextures.get(plan.outputTextureKey)
      if (!missingMessage || !findOutputSlot(plan.map)?.optional) {
        throw new Error(missingMessage ?? 'Preview output texture was not produced.')
      }
    }
    const outputView =
      output?.view ?? this.defaultMapViews.get(plan.map) ?? this.fallbackView
    const blitBindGroup = this.device.createBindGroup({
      layout: this.blitPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.sampler },
        { binding: 1, resource: outputView },
      ],
    })
    this.encodeFullscreenPass(
      encoder,
      this.context.getCurrentTexture().createView(),
      this.blitPipeline,
      blitBindGroup,
    )
    this.device.queue.submit([encoder.finish()])
  }

  private async renderStep(
    encoder: GPUCommandEncoder,
    step: PreviewStep,
    workspace: PreviewWorkspaceReader | null,
    sourceCache: MaterialSourceCache,
    missingTextures: Map<string, string>,
  ): Promise<void> {
    const resolvedSource = await resolveStepImageSource(step, workspace, sourceCache)
    if (resolvedSource.status === 'missing') {
      missingTextures.set(stepTextureKey(step), resolvedSource.message)
      return
    }
    if (resolvedSource.status === 'source') {
      const source = resolvedSource.source
      const sourceTexture = await this.loadSourceTexture(source.path, workspace)
      const target = this.createOutputTexture(step.resolution, step)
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
    const target = this.createOutputTexture(step.resolution, step)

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

  private createOutputTexture(size: number, step: PreviewStep): TextureResource {
    const texture = this.device.createTexture({
      size: [size, size, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    })
    const resource: TextureResource = { texture, view: texture.createView() }
    this.textures.set(stepTextureKey(step), resource)
    return resource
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
    const key = shaderPipelineCacheKey(step, shader)
    const cached = this.pipelines.get(key)
    if (cached) return cached
    const created = (async () => {
      try {
        const module = this.device.createShaderModule({ code: shader.code })
        const layout = createNodeShaderPipelineLayout(this.device, shader.inputs.length)
        return await this.device.createRenderPipelineAsync({
          layout,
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

  private createSolidTexture(pixels: readonly number[]): GPUTexture {
    const texture = this.device.createTexture({
      size: [1, 1, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    })
    this.device.queue.writeTexture(
      { texture },
      new Uint8Array(pixels),
      { bytesPerRow: 4, rowsPerImage: 1 },
      { width: 1, height: 1, depthOrArrayLayers: 1 },
    )
    this.solidTextures.push(texture)
    return texture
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
