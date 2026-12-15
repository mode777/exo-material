import { describe, expect, it, vi } from 'vitest'
import { probeWebGpu } from './probe'

function fakeCanvas(context: unknown): HTMLCanvasElement {
  return {
    getContext: vi.fn((id: string) => (id === 'webgpu' ? context : null)),
  } as unknown as HTMLCanvasElement
}

function fakeContext() {
  return {
    configure: vi.fn(),
    getCurrentTexture: vi.fn(() => ({ createView: vi.fn(() => ({ view: true })) })),
    unconfigure: vi.fn(),
  }
}

function fakeDevice() {
  const pass = { end: vi.fn() }
  const encoder = {
    beginRenderPass: vi.fn(() => pass),
    finish: vi.fn(() => ({ commands: true })),
  }
  const queue = {
    submit: vi.fn(),
    onSubmittedWorkDone: vi.fn(async () => undefined),
  }
  const device = {
    createCommandEncoder: vi.fn(() => encoder),
    queue,
    destroy: vi.fn(),
  }
  return { device, pass, encoder, queue }
}

function fakeGpu(adapter: unknown) {
  return {
    requestAdapter: vi.fn(async () => adapter),
    getPreferredCanvasFormat: vi.fn(() => 'bgra8unorm'),
  } as unknown as GPU
}

describe('probeWebGpu', () => {
  it('requests adapter/device, clears the canvas and reports adapter info', async () => {
    const context = fakeContext()
    const { device, encoder, queue, pass } = fakeDevice()
    const adapter = {
      requestDevice: vi.fn(async () => device),
      info: {
        vendor: 'Test Vendor',
        architecture: 'fake-arch',
        device: 'fake-device',
        description: 'Test GPU',
      },
    }
    const gpu = fakeGpu(adapter)
    const canvas = fakeCanvas(context)

    const handle = await probeWebGpu(canvas, { gpu })
    expect(handle.result).toMatchObject({
      ok: true,
      stage: 'done',
      adapterInfo: {
        vendor: 'Test Vendor',
        architecture: 'fake-arch',
        device: 'fake-device',
        description: 'Test GPU',
      },
    })
    expect(canvas.getContext).toHaveBeenCalledWith('webgpu')
    expect(context.configure).toHaveBeenCalledWith({
      device,
      format: 'bgra8unorm',
      alphaMode: 'opaque',
    })
    expect(encoder.beginRenderPass).toHaveBeenCalledWith({
      colorAttachments: [
        {
          view: { view: true },
          clearValue: { r: 0.12, g: 0.35, b: 0.55, a: 1 },
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
    })
    expect(pass.end).toHaveBeenCalled()
    expect(queue.submit).toHaveBeenCalledWith([{ commands: true }])
    expect(queue.onSubmittedWorkDone).toHaveBeenCalled()

    handle.dispose()
    handle.dispose()
    expect(context.unconfigure).toHaveBeenCalledTimes(1)
    expect(device.destroy).toHaveBeenCalledTimes(1)
  })

  it('reports missing WebGPU with an actionable message and no fallback', async () => {
    const handle = await probeWebGpu(fakeCanvas(null), { gpu: null })
    expect(handle.result.ok).toBe(false)
    expect(handle.result.stage).toBe('gpu')
    expect(handle.result.message).toMatch(/WebGPU is not available/i)
    expect(handle.result.message).toMatch(/does not fall back/i)
    expect(() => handle.dispose()).not.toThrow()
  })

  it('reports a null adapter', async () => {
    const handle = await probeWebGpu(fakeCanvas(null), { gpu: fakeGpu(null) })
    expect(handle.result).toMatchObject({ ok: false, stage: 'adapter' })
    expect(handle.result.message).toMatch(/No WebGPU adapter/i)
  })

  it('reports adapter request failures', async () => {
    const gpu = {
      requestAdapter: vi.fn(async () => {
        throw new Error('adapter boom')
      }),
      getPreferredCanvasFormat: vi.fn(() => 'bgra8unorm'),
    } as unknown as GPU
    const handle = await probeWebGpu(fakeCanvas(null), { gpu })
    expect(handle.result).toMatchObject({ ok: false, stage: 'adapter' })
    expect(handle.result.message).toContain('adapter boom')
  })

  it('reports device request failures', async () => {
    const adapter = {
      requestDevice: vi.fn(async () => {
        throw new Error('device boom')
      }),
    }
    const handle = await probeWebGpu(fakeCanvas(null), { gpu: fakeGpu(adapter) })
    expect(handle.result).toMatchObject({ ok: false, stage: 'device' })
    expect(handle.result.message).toContain('device boom')
  })

  it('reports missing canvas context and disposes the device', async () => {
    const { device } = fakeDevice()
    const adapter = { requestDevice: vi.fn(async () => device) }
    const handle = await probeWebGpu(fakeCanvas(null), { gpu: fakeGpu(adapter) })
    expect(handle.result).toMatchObject({ ok: false, stage: 'context' })
    expect(device.destroy).toHaveBeenCalledTimes(1)
  })

  it('reports configure failures and disposes the device', async () => {
    const context = fakeContext()
    context.configure.mockImplementation(() => {
      throw new Error('configure boom')
    })
    const { device } = fakeDevice()
    const adapter = { requestDevice: vi.fn(async () => device) }
    const handle = await probeWebGpu(fakeCanvas(context), { gpu: fakeGpu(adapter) })
    expect(handle.result).toMatchObject({ ok: false, stage: 'configure' })
    expect(handle.result.message).toContain('configure boom')
    expect(device.destroy).toHaveBeenCalledTimes(1)
  })

  it('reports render failures and disposes the device', async () => {
    const context = fakeContext()
    const { device } = fakeDevice()
    device.createCommandEncoder.mockImplementation(() => {
      throw new Error('render boom')
    })
    const adapter = { requestDevice: vi.fn(async () => device) }
    const handle = await probeWebGpu(fakeCanvas(context), { gpu: fakeGpu(adapter) })
    expect(handle.result).toMatchObject({ ok: false, stage: 'render' })
    expect(handle.result.message).toContain('render boom')
    expect(device.destroy).toHaveBeenCalledTimes(1)
  })
})
