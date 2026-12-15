export type WebGpuProbeStage =
  | 'gpu'
  | 'adapter'
  | 'device'
  | 'context'
  | 'configure'
  | 'render'
  | 'done'

export interface WebGpuAdapterInfo {
  vendor?: string
  architecture?: string
  device?: string
  description?: string
}

export interface WebGpuProbeResult {
  ok: boolean
  stage: WebGpuProbeStage
  message: string
  adapterInfo?: WebGpuAdapterInfo
}

export interface WebGpuProbeOptions {
  /** Injectable for tests; defaults to the global navigator.gpu. */
  gpu?: GPU | null
}

export interface WebGpuProbeHandle {
  result: WebGpuProbeResult
  dispose: () => void
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function failure(stage: WebGpuProbeStage, reason: string): WebGpuProbeHandle {
  return {
    result: {
      ok: false,
      stage,
      message: `${reason} Exo Material requires WebGPU and does not fall back to WebGL.`,
    },
    dispose: () => undefined,
  }
}

function defaultGpu(): GPU | null {
  if (typeof navigator === 'undefined') return null
  return (navigator as Navigator & { gpu?: GPU }).gpu ?? null
}

function readAdapterInfo(adapter: GPUAdapter): WebGpuAdapterInfo | undefined {
  const info = (adapter as GPUAdapter & {
    info?: { vendor?: string; architecture?: string; device?: string; description?: string }
  }).info
  if (!info) return undefined
  const result: WebGpuAdapterInfo = {}
  if (info.vendor) result.vendor = info.vendor
  if (info.architecture) result.architecture = info.architecture
  if (info.device) result.device = info.device
  if (info.description) result.description = info.description
  return Object.keys(result).length > 0 ? result : undefined
}

export async function probeWebGpu(
  canvas: HTMLCanvasElement,
  options: WebGpuProbeOptions = {},
): Promise<WebGpuProbeHandle> {
  const gpu = options.gpu !== undefined ? options.gpu : defaultGpu()
  if (!gpu) {
    return failure(
      'gpu',
      'WebGPU is not available in this browser. Use a WebGPU-capable browser (Chrome or Edge) and enable hardware acceleration.',
    )
  }

  let adapter: GPUAdapter | null
  try {
    adapter = await gpu.requestAdapter()
  } catch (error) {
    return failure('adapter', `WebGPU adapter request failed: ${messageOf(error)}.`)
  }
  if (!adapter) {
    return failure(
      'adapter',
      'No WebGPU adapter is available. Check that hardware acceleration and WebGPU are enabled in the browser.',
    )
  }

  let device: GPUDevice
  try {
    device = await adapter.requestDevice()
  } catch (error) {
    return failure('device', `WebGPU device request failed: ${messageOf(error)}.`)
  }

  let disposed = false
  const dispose = (): void => {
    if (disposed) return
    disposed = true
    try {
      context?.unconfigure?.()
    } catch {
      // Ignore cleanup errors after a failed probe.
    }
    try {
      device.destroy?.()
    } catch {
      // Ignore cleanup errors after a failed probe.
    }
  }

  let context: GPUCanvasContext | null
  try {
    context = canvas.getContext('webgpu') as GPUCanvasContext | null
  } catch (error) {
    const result = failure('context', `Could not create a WebGPU canvas context: ${messageOf(error)}.`)
    dispose()
    return result
  }
  if (!context) {
    const result = failure(
      'context',
      'Could not create a WebGPU canvas context. The browser may have WebGPU disabled for this frame.',
    )
    dispose()
    return result
  }

  try {
    const format = gpu.getPreferredCanvasFormat()
    context.configure({ device, format, alphaMode: 'opaque' })
  } catch (error) {
    const result = failure(
      'configure',
      `WebGPU canvas configuration failed: ${messageOf(error)}.`,
    )
    dispose()
    return result
  }

  try {
    const encoder = device.createCommandEncoder()
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: context.getCurrentTexture().createView(),
          clearValue: { r: 0.12, g: 0.35, b: 0.55, a: 1 },
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
    })
    pass.end()
    device.queue.submit([encoder.finish()])
    if (typeof device.queue.onSubmittedWorkDone === 'function') {
      await device.queue.onSubmittedWorkDone()
    }
  } catch (error) {
    const result = failure('render', `WebGPU canvas clear probe failed: ${messageOf(error)}.`)
    dispose()
    return result
  }

  const adapterInfo = readAdapterInfo(adapter)
  return {
    result: {
      ok: true,
      stage: 'done',
      message: 'WebGPU is available and the canvas clear probe succeeded.',
      ...(adapterInfo ? { adapterInfo } : {}),
    },
    dispose,
  }
}
