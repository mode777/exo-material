// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MaterialProject } from '../graph/types'
import { PbrSpherePanel } from './PbrSpherePanel'

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  renderSphere: vi.fn(),
  dispose: vi.fn(),
}))

vi.mock('../webgpu/previewRenderer', () => ({
  WebGpuPreviewRenderer: { create: mocks.create },
}))

const workspace = {
  readText: vi.fn(async (path: string) => ({ path, version: 'v1', text: '{}' })),
  readBinary: vi.fn(async (path: string) => ({
    path,
    version: 'v1',
    bytes: new ArrayBuffer(0),
  })),
}

beforeEach(() => {
  mocks.create.mockReset()
  mocks.renderSphere.mockReset()
  mocks.dispose.mockReset()
  mocks.create.mockResolvedValue({
    renderSphere: mocks.renderSphere,
    dispose: mocks.dispose,
  })
  mocks.renderSphere.mockResolvedValue({ ok: true })
})

afterEach(() => cleanup())

function makeProject(): MaterialProject {
  return {
    schemaVersion: 1,
    nodes: [
      { id: 'grad', type: 'gradient', x: 0, y: 0, params: { angle: 0, scale: 1 } },
      { id: 'out', type: 'material-output', x: 300, y: 0, params: {} },
    ],
    connections: [
      { id: 'c1', from: { nodeId: 'grad', portId: 'out' }, to: { nodeId: 'out', portId: 'baseColor' } },
    ],
    exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
  }
}

describe('PbrSpherePanel', () => {
  it('creates a renderer and renders the sphere for the project', async () => {
    const project = makeProject()
    render(<PbrSpherePanel project={project} workspace={workspace} />)
    expect(screen.getByLabelText('PBR sphere preview canvas')).toBeTruthy()
    await waitFor(() =>
      expect(mocks.renderSphere).toHaveBeenCalledWith(project, workspace, { yaw: 0, pitch: 0 }),
    )
  })

  it('re-renders after graph edits and shows render errors', async () => {
    const project = makeProject()
    const view = render(<PbrSpherePanel project={project} workspace={workspace} />)
    await waitFor(() => expect(mocks.renderSphere).toHaveBeenCalledTimes(1))

    const updated = makeProject()
    updated.nodes[0].params.angle = 45
    mocks.renderSphere.mockResolvedValueOnce({
      ok: false,
      error: 'Graph validation failed: Required input "Base Color / Diffuse" is not connected.',
    })
    view.rerender(<PbrSpherePanel project={updated} workspace={workspace} />)
    expect((await screen.findByRole('alert')).textContent).toContain('Graph validation failed')
    expect(mocks.renderSphere).toHaveBeenLastCalledWith(updated, workspace, { yaw: 0, pitch: 0 })
  })

  it('shows initialization failures and disposes on unmount', async () => {
    const view = render(<PbrSpherePanel project={makeProject()} workspace={workspace} />)
    await waitFor(() => expect(mocks.renderSphere).toHaveBeenCalled())
    view.unmount()
    expect(mocks.dispose).toHaveBeenCalledTimes(1)

    mocks.create.mockRejectedValueOnce(new Error('WebGPU is not available.'))
    render(<PbrSpherePanel project={makeProject()} workspace={workspace} />)
    expect((await screen.findByRole('alert')).textContent).toContain('WebGPU is not available')
  })

  it('re-renders when the project export resolution changes', async () => {
    const project = makeProject()
    const view = render(<PbrSpherePanel project={project} workspace={workspace} />)
    await waitFor(() => expect(mocks.renderSphere).toHaveBeenCalledTimes(1))

    const updated = makeProject()
    updated.exportSettings.resolution = '4k'
    view.rerender(<PbrSpherePanel project={updated} workspace={workspace} />)
    await waitFor(() =>
      expect(mocks.renderSphere).toHaveBeenLastCalledWith(updated, workspace, {
        yaw: 0,
        pitch: 0,
      }),
    )
  })

  it('orbits with pointer drag and stops after release or cancel', async () => {
    render(<PbrSpherePanel project={makeProject()} workspace={workspace} />)
    await waitFor(() => expect(mocks.renderSphere).toHaveBeenCalledTimes(1))
    const canvas = screen.getByLabelText('PBR sphere preview canvas')
    Object.defineProperty(canvas, 'setPointerCapture', { value: vi.fn(), configurable: true })
    Object.defineProperty(canvas, 'releasePointerCapture', { value: vi.fn(), configurable: true })

    fireEvent.pointerDown(canvas, { pointerId: 1, isPrimary: true, button: 0, clientX: 10, clientY: 10 })
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 30, clientY: 20 })
    await waitFor(() =>
      expect(mocks.renderSphere).toHaveBeenLastCalledWith(
        expect.anything(),
        workspace,
        expect.objectContaining({ yaw: 0.2, pitch: 0.1 }),
      ),
    )

    fireEvent.pointerUp(canvas, { pointerId: 1, clientX: 30, clientY: 20 })
    const callsAfterRelease = mocks.renderSphere.mock.calls.length
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 90, clientY: 90 })
    await Promise.resolve()
    expect(mocks.renderSphere.mock.calls.length).toBe(callsAfterRelease)

    fireEvent.pointerDown(canvas, { pointerId: 2, isPrimary: true, button: 0, clientX: 0, clientY: 0 })
    fireEvent.pointerCancel(canvas, { pointerId: 2 })
    const callsAfterCancel = mocks.renderSphere.mock.calls.length
    fireEvent.pointerMove(canvas, { pointerId: 2, clientX: 50, clientY: 50 })
    await Promise.resolve()
    expect(mocks.renderSphere.mock.calls.length).toBe(callsAfterCancel)
  })

  it('shows an actionable error when the bundled HDRI fails to render', async () => {
    mocks.renderSphere.mockResolvedValue({
      ok: false,
      error:
        'PBR sphere render failed: Bundled HDRI lighting asset is unavailable. Does not fall back to WebGL.',
    })
    render(<PbrSpherePanel project={makeProject()} workspace={workspace} />)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/Bundled HDRI/)
    expect(alert.textContent).toMatch(/WebGL/)
  })
})
