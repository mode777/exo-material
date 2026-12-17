import { DEFAULT_MAP_RGBA, type PbrMap } from '../graph/catalog'
import type { MaterialProject } from '../graph/types'
import { buildPreviewPlan, PREVIEW_SIZE, type PreviewPlan, type PreviewStep } from './graphPlan'
import { loadBundledHdri, uploadRadianceHdr } from './hdri'
import { DEFAULT_SPHERE_ORBIT, type SphereOrbit } from './pbrOrbit'
import {
  buildSpherePlan,
  resolveSpherePreviewResolution,
  type SpherePlan,
} from './pbrPlan'
import { generateSphereShader } from './pbrShader'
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

export type PreviewRenderResult = { ok: true } | { ok: false; error: string }

export interface WebGpuPreviewRendererOptions {
  /** Injectable for tests; defaults to the global navigator.gpu. */
  gpu?: GPU | null
  /** Injectable for tests; defaults to loading the bundled HDRI asset URL. */
  loadHdri?: () => Promise<Uint8Array>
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
  private readonly blackView: GPUTextureView
  private readonly grayView: GPUTextureView
  private readonly flatNormalView: GPUTextureView
  private readonly defaultMapViews: Record<PbrMap, GPUTextureView>
  private readonly solidTextures: GPUTexture[] = []
  private readonly pipelines = new Map<string, Promise<GPURenderPipeline>>()
  private readonly sourcePipelines = new Map<string, Promise<GPURenderPipeline>>()
  private readonly maxTextureDimension2D: number
  private readonly sphereUniformBuffer: GPUBuffer
  private textures = new Map<string, TextureResource>()
  private sourceTextures = new Map<string, TextureResource>()
  private transientBuffers: GPUBuffer[] = []
  private environment: TextureResource | null = null
  private sphereCacheKey: string | null = null
  private spherePlan: SpherePlan | null = null
  private configuredCanvasSize = PREVIEW_SIZE
  private disposed = false
  private queue: Promise<unknown> = Promise.resolve()

  private constructor(
    private readonly device: GPUDevice,
    private readonly context: GPUCanvasContext,
    private readonly canvas: HTMLCanvasElement,
    private readonly canvasFormat: GPUTextureFormat,
    private readonly blitPipeline: GPURenderPipeline,
    private readonly spherePipeline: GPURenderPipeline,
    private readonly hdriLoader: () => Promise<Uint8Array>,
  ) {
    this.maxTextureDimension2D = device.limits?.maxTextureDimension2D ?? 8192
    this.sphereUniformBuffer = device.createBuffer({
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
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
      new Uint8Array([...DEFAULT_MAP_RGBA.baseColor]),
      { bytesPerRow: 4, rowsPerImage: 1 },
      { width: 1, height: 1, depthOrArrayLayers: 1 },
    )
    this.fallbackView = this.fallbackTexture.createView()
    this.blackView = this.createSolidTexture(DEFAULT_MAP_RGBA.metalness).createView()
    this.grayView = this.createSolidTexture(DEFAULT_MAP_RGBA.roughness).createView()
    this.flatNormalView = this.createSolidTexture(DEFAULT_MAP_RGBA.normal).createView()
    this.defaultMapViews = {
      baseColor: this.fallbackView,
      normal: this.flatNormalView,
      roughness: this.grayView,
      metalness: this.blackView,
      ao: this.createSolidTexture(DEFAULT_MAP_RGBA.ao).createView(),
      height: this.grayView,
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
      const sphereModule = device.createShaderModule({ code: generateSphereShader() })
      const [blitPipeline, spherePipeline] = await Promise.all([
        device.createRenderPipelineAsync({
          layout: 'auto',
          vertex: { module: blitModule, entryPoint: 'vs' },
          fragment: {
            module: blitModule,
            entryPoint: 'fs',
            targets: [{ format }],
          },
          primitive: { topology: 'triangle-list' },
        }),
        device.createRenderPipelineAsync({
          layout: 'auto',
          vertex: { module: sphereModule, entryPoint: 'vs' },
          fragment: {
            module: sphereModule,
            entryPoint: 'fs',
            targets: [{ format }],
          },
          primitive: { topology: 'triangle-list' },
        }),
      ])
      return new WebGpuPreviewRenderer(
        device,
        context,
        canvas,
        format,
        blitPipeline,
        spherePipeline,
        options.loadHdri ?? (() => loadBundledHdri()),
      )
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

  renderSphere(
    project: MaterialProject,
    workspace: PreviewWorkspaceReader | null = null,
    orbit: SphereOrbit = DEFAULT_SPHERE_ORBIT,
  ): Promise<PreviewRenderResult> {
    const run = this.queue.then(() => this.doRenderSphere(project, workspace, orbit))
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
      this.sphereUniformBuffer.destroy()
    } catch {
      // Ignore cleanup errors after device loss.
    }
    try {
      this.environment?.texture.destroy()
    } catch {
      // Ignore cleanup errors after device loss.
    }
    this.environment = null
    this.sphereCacheKey = null
    this.spherePlan = null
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

  private async doRenderSphere(
    project: MaterialProject,
    workspace: PreviewWorkspaceReader | null,
    orbit: SphereOrbit,
  ): Promise<PreviewRenderResult> {
    if (this.disposed) return { ok: false, error: 'Preview renderer was disposed.' }
    const target = resolveSpherePreviewResolution(
      project.exportSettings.resolution,
      this.maxTextureDimension2D,
    )
    if (!target.ok) return { ok: false, error: target.error }
    const planResult = buildSpherePlan(project, target.resolution)
    if (!planResult.ok) return { ok: false, error: planResult.error }
    try {
      const cacheKey = `${planResult.plan.resolution}:${JSON.stringify(project)}`
      await this.renderSpherePlan(planResult.plan, cacheKey, workspace, orbit)
      return { ok: true }
    } catch (error) {
      return { ok: false, error: `PBR sphere render failed: ${messageOf(error)}` }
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

  private async ensureEnvironment(): Promise<TextureResource> {
    if (this.environment) return this.environment
    let bytes: Uint8Array
    try {
      bytes = await this.hdriLoader()
    } catch (error) {
      throw new Error(
        `Bundled HDRI lighting asset is unavailable: ${messageOf(error)} Exo Material requires its bundled HDRI and does not fall back to WebGL.`,
        { cause: error },
      )
    }
    const uploaded = uploadRadianceHdr(this.device, bytes)
    if (!uploaded.ok) {
      throw new Error(
        `${uploaded.error} Exo Material requires its bundled HDRI and does not fall back to WebGL.`,
      )
    }
    this.environment = { texture: uploaded.texture, view: uploaded.view }
    return this.environment
  }

  private async renderSpherePlan(
    plan: SpherePlan,
    cacheKey: string,
    workspace: PreviewWorkspaceReader | null,
    orbit: SphereOrbit,
  ): Promise<void> {
    this.prepareCanvas(plan.resolution)
    const environment = await this.ensureEnvironment()
    const reuseMaps = this.sphereCacheKey === cacheKey && this.spherePlan !== null
    const encoder = this.device.createCommandEncoder()
    if (!reuseMaps) {
      this.destroyTransient()
      this.sphereCacheKey = null
      this.spherePlan = null
      for (const step of plan.steps) {
        await this.renderStep(encoder, step, workspace)
      }
      this.sphereCacheKey = cacheKey
      this.spherePlan = plan
    }
    const activePlan = this.spherePlan ?? plan
    this.device.queue.writeBuffer(
      this.sphereUniformBuffer,
      0,
      new Float32Array([orbit.yaw, orbit.pitch, 0, 0]) as Float32Array<ArrayBuffer>,
    )
    const bindGroup = this.device.createBindGroup({
      layout: this.spherePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.sampler },
        { binding: 1, resource: this.mapView(activePlan.maps.baseColor, this.fallbackView) },
        { binding: 2, resource: this.mapView(activePlan.maps.normal, this.flatNormalView) },
        { binding: 3, resource: this.mapView(activePlan.maps.roughness, this.grayView) },
        { binding: 4, resource: this.mapView(activePlan.maps.metalness, this.blackView) },
        { binding: 5, resource: this.mapView(activePlan.maps.ao, this.fallbackView) },
        { binding: 6, resource: environment.view },
        { binding: 7, resource: { buffer: this.sphereUniformBuffer } },
      ],
    })
    this.encodeFullscreenPass(
      encoder,
      this.context.getCurrentTexture().createView(),
      this.spherePipeline,
      bindGroup,
    )
    this.device.queue.submit([encoder.finish()])
  }

  private mapView(textureKey: string | undefined, fallback: GPUTextureView): GPUTextureView {
    if (!textureKey) return fallback
    return this.textures.get(textureKey)?.view ?? fallback
  }

  private async renderPlan(
    plan: PreviewPlan,
    workspace: PreviewWorkspaceReader | null,
  ): Promise<void> {
    this.prepareCanvas(PREVIEW_SIZE)
    this.destroyTransient()
    this.sphereCacheKey = null
    this.spherePlan = null
    const encoder = this.device.createCommandEncoder()
    for (const step of plan.steps) {
      await this.renderStep(encoder, step, workspace)
    }

    const output = plan.outputTextureKey
      ? this.textures.get(plan.outputTextureKey)
      : undefined
    if (plan.outputTextureKey && !output) {
      throw new Error('Preview output texture was not produced.')
    }
    const outputView = output?.view ?? this.defaultMapViews[plan.map]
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
  ): Promise<void> {
    if (step.nodeType === 'image' || step.nodeType === 'material') {
      const source = await this.resolveStepSource(step, workspace)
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
