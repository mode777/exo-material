import type { MaterialProject } from '../graph/types'
import { buildPreviewPlan, PREVIEW_SIZE, type PreviewPlan, type PreviewStep } from './graphPlan'
import { generateNodeShader, type GeneratedNodeShader } from './shaderGen'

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
  private readonly pipelines = new Map<string, Promise<GPURenderPipeline>>()
  private textures = new Map<string, TextureResource>()
  private transientBuffers: GPUBuffer[] = []
  private disposed = false
  private queue: Promise<unknown> = Promise.resolve()

  private constructor(
    private readonly device: GPUDevice,
    private readonly context: GPUCanvasContext,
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
      throw new Error(`Could not create a WebGPU canvas context: ${messageOf(error)}.`, { cause: error })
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
      throw new Error(`WebGPU canvas configuration failed: ${messageOf(error)}.`, { cause: error })
    }

    try {
      const module = device.createShaderModule({ code: BLIT_SHADER })
      const blitPipeline = await device.createRenderPipelineAsync({
        layout: 'auto',
        vertex: { module, entryPoint: 'vs' },
        fragment: {
          module,
          entryPoint: 'fs',
          targets: [{ format }],
        },
        primitive: { topology: 'triangle-list' },
      })
      return new WebGpuPreviewRenderer(device, context, blitPipeline)
    } catch (error) {
      context.unconfigure?.()
      device.destroy?.()
      throw new Error(`WebGPU blit pipeline creation failed: ${messageOf(error)}.`, { cause: error })
    }
  }

  renderProject(project: MaterialProject, outputNodeId: string): Promise<PreviewRenderResult> {
    const run = this.queue.then(() => this.doRender(project, outputNodeId))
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
  }

  private async doRender(
    project: MaterialProject,
    outputNodeId: string,
  ): Promise<PreviewRenderResult> {
    if (this.disposed) return { ok: false, error: 'Preview renderer was disposed.' }
    const planResult = buildPreviewPlan(project, outputNodeId, PREVIEW_SIZE)
    if (!planResult.ok) return { ok: false, error: planResult.error }
    try {
      await this.renderPlan(planResult.plan)
      return { ok: true }
    } catch (error) {
      return { ok: false, error: `Preview render failed: ${messageOf(error)}` }
    }
  }

  private async renderPlan(plan: PreviewPlan): Promise<void> {
    this.destroyTransient()
    const size = plan.resolution
    const encoder = this.device.createCommandEncoder()

    for (const step of plan.steps) {
      const shader = generateNodeShader(step)
      const pipeline = await this.getPipeline(step, shader)
      const texture = this.device.createTexture({
        size: [size, size, 1],
        format: 'rgba8unorm',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      })
      const resource: TextureResource = { texture, view: texture.createView() }
      this.textures.set(`${step.nodeId}:${step.portId}`, resource)

      const uniformBuffer = this.device.createBuffer({
        size: shader.uniforms.byteLength,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      })
      this.transientBuffers.push(uniformBuffer)
      this.device.queue.writeBuffer(uniformBuffer, 0, shader.uniforms as Float32Array<ArrayBuffer>)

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
      const pass = encoder.beginRenderPass({
        colorAttachments: [
          {
            view: resource.view,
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

    const output = this.textures.get(plan.outputTextureKey)
    if (!output) throw new Error('Preview output texture was not produced.')
    const blitBindGroup = this.device.createBindGroup({
      layout: this.blitPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.sampler },
        { binding: 1, resource: output.view },
      ],
    })
    const canvasView = this.context.getCurrentTexture().createView()
    const blitPass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: canvasView,
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
    })
    blitPass.setPipeline(this.blitPipeline)
    blitPass.setBindGroup(0, blitBindGroup)
    blitPass.draw(3)
    blitPass.end()
    this.device.queue.submit([encoder.finish()])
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
        throw new Error(
          `Shader pipeline failed for ${step.nodeType}: ${messageOf(error)}`,
          { cause: error },
        )
      }
    })()
    this.pipelines.set(key, created)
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
