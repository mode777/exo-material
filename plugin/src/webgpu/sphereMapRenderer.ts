// WebGPU remains the only backend for PBR sphere map generation. Node shaders
// run at the project export resolution target (1k/2k/4k with the 1k fallback),
// and only the bounded display readback leaves WebGPU.
import { DEFAULT_MAP_RGBA } from '../graph/catalog'
import type { MaterialProject } from '../graph/types'
import type { SphereMapPixels } from '../sphere/types'
import { DEFAULT_SPHERE_ORBIT, type SphereOrbit } from './pbrOrbit'
import {
  buildSpherePlan,
  resolveSpherePreviewResolution,
  SPHERE_MAPS,
  type SphereMap,
  type SpherePlan,
} from './pbrPlan'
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
import type { PreviewStep } from './graphPlan'

export const SPHERE_PREVIEW_MAP_SIZE = 512

export type SphereMapRenderResult =
  | {
      ok: true
      width: number
      height: number
      resolution: number
      maps: Record<SphereMap, SphereMapPixels>
    }
  | { ok: false; error: string }

export interface SphereMapRendererOptions {
  /** Injectable for tests; defaults to the global navigator.gpu. */
  gpu?: GPU | null
}

interface TextureResource {
  texture: GPUTexture
  view: GPUTextureView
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

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function defaultGpu(): GPU | null {
  if (typeof navigator === 'undefined') return null
  return (navigator as Navigator & { gpu?: GPU }).gpu ?? null
}

function createDefaultSphereMapPixels(map: SphereMap, size: number): Uint8ClampedArray {
  const [r, g, b, a] = DEFAULT_MAP_RGBA[map]
  const pixels = new Uint8ClampedArray(size * size * 4)
  for (let index = 0; index < pixels.length; index += 4) {
    pixels[index] = r
    pixels[index + 1] = g
    pixels[index + 2] = b
    pixels[index + 3] = a
  }
  return pixels
}

function packAlignedRows(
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

interface CachedSphereMaps {
  width: number
  height: number
  resolution: number
  maps: Record<SphereMap, SphereMapPixels>
}

export class SphereMapRenderer {
  private readonly sampler: GPUSampler
  private readonly fallbackTexture: GPUTexture
  private readonly fallbackView: GPUTextureView
  private readonly blitPipeline: GPURenderPipeline
  private readonly pipelines = new Map<string, Promise<GPURenderPipeline>>()
  private readonly sourcePipelines = new Map<string, Promise<GPURenderPipeline>>()
  private readonly maxTextureDimension2D: number
  private textures = new Map<string, TextureResource>()
  private sourceTextures = new Map<string, TextureResource>()
  private transientTextures: GPUTexture[] = []
  private transientBuffers: GPUBuffer[] = []
  private cacheKey: string | null = null
  private cached: CachedSphereMaps | null = null
  private disposed = false
  private queue: Promise<unknown> = Promise.resolve()

  private constructor(
    private readonly device: GPUDevice,
    blitPipeline: GPURenderPipeline,
  ) {
    this.blitPipeline = blitPipeline
    this.maxTextureDimension2D = device.limits?.maxTextureDimension2D ?? 8192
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
  }

  static async create(
    options: SphereMapRendererOptions = {},
  ): Promise<SphereMapRenderer> {
    const gpu = options.gpu !== undefined ? options.gpu : defaultGpu()
    if (!gpu) {
      throw new Error(
        'WebGPU is not available in this browser. Use a WebGPU-capable browser (Chrome or Edge) and enable hardware acceleration. Exo Material does not fall back to WebGL for map generation.',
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
      const module = device.createShaderModule({ code: BLIT_SHADER })
      const blitPipeline = await device.createRenderPipelineAsync({
        layout: 'auto',
        vertex: { module, entryPoint: 'vs' },
        fragment: {
          module,
          entryPoint: 'fs',
          targets: [{ format: 'rgba8unorm' }],
        },
        primitive: { topology: 'triangle-list' },
      })
      return new SphereMapRenderer(device, blitPipeline)
    } catch (error) {
      device.destroy?.()
      throw new Error(`WebGPU sphere map pipeline creation failed: ${messageOf(error)}.`, {
        cause: error,
      })
    }
  }

  renderSphereMaps(
    project: MaterialProject,
    workspace: PreviewWorkspaceReader | null = null,
    orbit: SphereOrbit = DEFAULT_SPHERE_ORBIT,
  ): Promise<SphereMapRenderResult> {
    // Orientation is applied by the sphere display layer; maps are cached so
    // orbit-only changes reuse the generated preview maps.
    void orbit
    const run = this.queue.then(() => this.doRender(project, workspace))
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
    this.cacheKey = null
    this.cached = null
    this.pipelines.clear()
    this.sourcePipelines.clear()
  }

  private async doRender(
    project: MaterialProject,
    workspace: PreviewWorkspaceReader | null,
  ): Promise<SphereMapRenderResult> {
    if (this.disposed) return { ok: false, error: 'PBR sphere map renderer was disposed.' }
    const target = resolveSpherePreviewResolution(
      project.exportSettings.resolution,
      this.maxTextureDimension2D,
    )
    if (!target.ok) return { ok: false, error: target.error }
    const planResult = buildSpherePlan(project, target.resolution)
    if (!planResult.ok) return { ok: false, error: planResult.error }
    try {
      const cacheKey = `${planResult.plan.resolution}:${JSON.stringify(project)}`
      if (this.cacheKey === cacheKey && this.cached) {
        return { ok: true, ...this.cached }
      }
      const maps = await this.renderPlan(planResult.plan, workspace)
      const previewSize = Math.min(SPHERE_PREVIEW_MAP_SIZE, planResult.plan.resolution)
      const cached: CachedSphereMaps = {
        width: previewSize,
        height: previewSize,
        resolution: planResult.plan.resolution,
        maps,
      }
      this.cacheKey = cacheKey
      this.cached = cached
      return { ok: true, ...cached }
    } catch (error) {
      return { ok: false, error: `PBR sphere map generation failed: ${messageOf(error)}` }
    }
  }

  private async renderPlan(
    plan: SpherePlan,
    workspace: PreviewWorkspaceReader | null,
  ): Promise<Record<SphereMap, SphereMapPixels>> {
    this.destroyTransient()
    const previewSize = Math.min(SPHERE_PREVIEW_MAP_SIZE, plan.resolution)
    const encoder = this.device.createCommandEncoder()
    for (const step of plan.steps) {
      await this.renderStep(encoder, step, workspace)
    }

    const readbacks = new Map<
      SphereMap,
      { buffer: GPUBuffer; alignedBytesPerRow: number }
    >()
    for (const map of SPHERE_MAPS) {
      const textureKey = plan.maps[map]
      if (!textureKey) continue
      const source = this.textures.get(textureKey)
      if (!source) throw new Error(`Sphere map output texture for "${map}" was not produced.`)
      const previewTexture = this.device.createTexture({
        size: [previewSize, previewSize, 1],
        format: 'rgba8unorm',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
      })
      this.transientTextures.push(previewTexture)
      const previewView = previewTexture.createView()
      const bindGroup = this.device.createBindGroup({
        layout: this.blitPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: this.sampler },
          { binding: 1, resource: source.view },
        ],
      })
      this.encodeFullscreenPass(encoder, previewView, this.blitPipeline, bindGroup)
      const alignedBytesPerRow = Math.ceil((previewSize * 4) / 256) * 256
      const buffer = this.device.createBuffer({
        size: alignedBytesPerRow * previewSize,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      })
      this.transientBuffers.push(buffer)
      encoder.copyTextureToBuffer(
        { texture: previewTexture },
        { buffer, bytesPerRow: alignedBytesPerRow, rowsPerImage: previewSize },
        { width: previewSize, height: previewSize, depthOrArrayLayers: 1 },
      )
      readbacks.set(map, { buffer, alignedBytesPerRow })
    }

    this.device.queue.submit([encoder.finish()])

    const maps = {} as Record<SphereMap, SphereMapPixels>
    for (const map of SPHERE_MAPS) {
      const readback = readbacks.get(map)
      if (!readback) {
        maps[map] = {
          width: previewSize,
          height: previewSize,
          pixels: createDefaultSphereMapPixels(map, previewSize),
        }
        continue
      }
      await readback.buffer.mapAsync(GPUMapMode.READ)
      const mapped = new Uint8Array(readback.buffer.getMappedRange())
      const pixels = packAlignedRows(
        mapped,
        previewSize,
        previewSize,
        readback.alignedBytesPerRow,
      )
      readback.buffer.unmap()
      maps[map] = { width: previewSize, height: previewSize, pixels }
    }
    return maps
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

  private destroyTransient(): void {
    for (const resource of this.textures.values()) {
      try {
        resource.texture.destroy()
      } catch {
        // Ignore cleanup errors.
      }
    }
    this.textures = new Map()
    for (const texture of this.transientTextures) {
      try {
        texture.destroy()
      } catch {
        // Ignore cleanup errors.
      }
    }
    this.transientTextures = []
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
