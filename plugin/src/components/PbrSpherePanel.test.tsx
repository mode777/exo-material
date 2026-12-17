// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MaterialProject } from '../graph/types'
import { PbrSpherePanel } from './PbrSpherePanel'

const mocks = vi.hoisted(() => ({
  createMapRenderer: vi.fn(),
  createDisplayRenderer: vi.fn(),
  renderSphereMaps: vi.fn(),
  disposeMapRenderer: vi.fn(),
  setMaps: vi.fn(),
  setOrbit: vi.fn(),
  renderDisplay: vi.fn(),
  disposeDisplay: vi.fn(),
}))

vi.mock('../webgpu/sphereMapRenderer', () => ({
  SphereMapRenderer: { create: mocks.createMapRenderer },
}))

vi.mock('../sphere/SpherePreviewRenderer', () => ({
  SpherePreviewRenderer: { create: mocks.createDisplayRenderer },
}))

const workspace = {
  readText: vi.fn(async (path: string) => ({ path, version: 'v1', text: '{}' })),
  readBinary: vi.fn(async (path: string) => ({
    path,
    version: 'v1',
    bytes: new ArrayBuffer(0),
  })),
}

function makeMaps() {
  const pixels = (rgba: number[]) => ({
    width: 1,
    height: 1,
    pixels: new Uint8ClampedArray(rgba),
  })
  return {
    baseColor: pixels([255, 100, 50, 255]),
    normal: pixels([128, 128, 255, 255]),
    roughness: pixels([128, 128, 128, 255]),
    metalness: pixels([0, 0, 0, 255]),
    ao: pixels([255, 255, 255, 255]),
  }
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset()
  mocks.createMapRenderer.mockResolvedValue({
    renderSphereMaps: mocks.renderSphereMaps,
    dispose: mocks.disposeMapRenderer,
  })
  mocks.createDisplayRenderer.mockResolvedValue({
    setMaps: mocks.setMaps,
    setOrbit: mocks.setOrbit,
    render: mocks.renderDisplay,
    dispose: mocks.disposeDisplay,
  })
  mocks.renderSphereMaps.mockResolvedValue({
    ok: true,
    width: 1,
    height: 1,
    resolution: 2048,
    maps: makeMaps(),
  })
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
  it('creates both renderers and displays WebGPU-generated maps', async () => {
    const project = makeProject()
    const maps = makeMaps()
    mocks.renderSphereMaps.mockResolvedValue({
      ok: true,
      width: 1,
      height: 1,
      resolution: 2048,
      maps,
    })
    render(<PbrSpherePanel project={project} workspace={workspace} />)
    expect(screen.getByLabelText('PBR sphere preview canvas')).toBeTruthy()
    await waitFor(() =>
      expect(mocks.renderSphereMaps).toHaveBeenCalledWith(project, workspace, { yaw: 0, pitch: 0 }),
    )
    await waitFor(() => expect(mocks.setMaps).toHaveBeenCalledWith(maps))
    await waitFor(() => expect(mocks.renderDisplay).toHaveBeenCalled())
  })

  it('regenerates maps after graph edits and shows map generation errors', async () => {
    const project = makeProject()
    const view = render(<PbrSpherePanel project={project} workspace={workspace} />)
    await waitFor(() => expect(mocks.renderSphereMaps).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(mocks.setMaps).toHaveBeenCalledTimes(1))

    const updated = makeProject()
    updated.nodes[0].params.angle = 45
    mocks.renderSphereMaps.mockResolvedValueOnce({
      ok: false,
      error: 'Graph validation failed: Required input "Base Color / Diffuse" is not connected.',
    })
    view.rerender(<PbrSpherePanel project={updated} workspace={workspace} />)
    expect((await screen.findByRole('alert')).textContent).toContain('Graph validation failed')
    expect(mocks.renderSphereMaps).toHaveBeenLastCalledWith(updated, workspace, { yaw: 0, pitch: 0 })
    expect(mocks.setMaps).toHaveBeenCalledTimes(1)
  })

  it('shows initialization failures and disposes both renderers on unmount', async () => {
    const view = render(<PbrSpherePanel project={makeProject()} workspace={workspace} />)
    await waitFor(() => expect(mocks.renderSphereMaps).toHaveBeenCalled())
    await waitFor(() => expect(mocks.setMaps).toHaveBeenCalled())
    view.unmount()
    expect(mocks.disposeMapRenderer).toHaveBeenCalledTimes(1)
    expect(mocks.disposeDisplay).toHaveBeenCalledTimes(1)

    mocks.createMapRenderer.mockRejectedValueOnce(new Error('WebGPU is not available.'))
    render(<PbrSpherePanel project={makeProject()} workspace={workspace} />)
    expect((await screen.findByRole('alert')).textContent).toContain('WebGPU is not available')
  })

  it('shows an actionable display renderer error independently', async () => {
    mocks.createDisplayRenderer.mockRejectedValueOnce(
      new Error(
        'PBR sphere display renderer could not initialize WebGL: no context. 2D previews and export remain available on WebGPU.',
      ),
    )
    render(<PbrSpherePanel project={makeProject()} workspace={workspace} />)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/could not initialize WebGL/)
    expect(alert.textContent).toMatch(/2D previews and export remain available/)
  })

  it('regenerates maps when the project export resolution changes', async () => {
    const project = makeProject()
    const view = render(<PbrSpherePanel project={project} workspace={workspace} />)
    await waitFor(() => expect(mocks.renderSphereMaps).toHaveBeenCalledTimes(1))

    const updated = makeProject()
    updated.exportSettings.resolution = '4k'
    view.rerender(<PbrSpherePanel project={updated} workspace={workspace} />)
    await waitFor(() =>
      expect(mocks.renderSphereMaps).toHaveBeenLastCalledWith(updated, workspace, {
        yaw: 0,
        pitch: 0,
      }),
    )
  })

  it('orbits only the display without regenerating maps and stops after release or cancel', async () => {
    render(<PbrSpherePanel project={makeProject()} workspace={workspace} />)
    await waitFor(() => expect(mocks.renderSphereMaps).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(mocks.setMaps).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(mocks.setOrbit).toHaveBeenCalled())
    mocks.setOrbit.mockClear()
    mocks.renderDisplay.mockClear()

    const canvas = screen.getByLabelText('PBR sphere preview canvas')
    Object.defineProperty(canvas, 'setPointerCapture', { value: vi.fn(), configurable: true })
    Object.defineProperty(canvas, 'releasePointerCapture', { value: vi.fn(), configurable: true })

    fireEvent.pointerDown(canvas, { pointerId: 1, isPrimary: true, button: 0, clientX: 10, clientY: 10 })
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 30, clientY: 20 })
    await waitFor(() =>
      expect(mocks.setOrbit).toHaveBeenLastCalledWith(
        expect.objectContaining({ yaw: 0.2, pitch: 0.1 }),
      ),
    )
    await waitFor(() => expect(mocks.renderDisplay).toHaveBeenCalled())
    expect(mocks.renderSphereMaps).toHaveBeenCalledTimes(1)
    expect(mocks.setMaps).toHaveBeenCalledTimes(1)

    fireEvent.pointerUp(canvas, { pointerId: 1, clientX: 30, clientY: 20 })
    const orbitCallsAfterRelease = mocks.setOrbit.mock.calls.length
    fireEvent.pointerMove(canvas, { pointerId: 1, clientX: 90, clientY: 90 })
    await Promise.resolve()
    expect(mocks.setOrbit.mock.calls.length).toBe(orbitCallsAfterRelease)

    fireEvent.pointerDown(canvas, { pointerId: 2, isPrimary: true, button: 0, clientX: 0, clientY: 0 })
    fireEvent.pointerCancel(canvas, { pointerId: 2 })
    const orbitCallsAfterCancel = mocks.setOrbit.mock.calls.length
    fireEvent.pointerMove(canvas, { pointerId: 2, clientX: 50, clientY: 50 })
    await Promise.resolve()
    expect(mocks.setOrbit.mock.calls.length).toBe(orbitCallsAfterCancel)
  })

  it('shows an actionable error when the bundled HDRI fails to load', async () => {
    mocks.createDisplayRenderer.mockRejectedValueOnce(
      new Error(
        'Bundled HDRI lighting asset is unavailable: missing. Exo Material requires its bundled environment map and does not fetch a remote environment map at runtime.',
      ),
    )
    render(<PbrSpherePanel project={makeProject()} workspace={workspace} />)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/Bundled HDRI/)
    expect(alert.textContent).toMatch(/does not fetch a remote environment map/)
  })

  it('reports map generation failure without substituting the display renderer maps', async () => {
    mocks.renderSphereMaps.mockResolvedValue({
      ok: false,
      error: 'PBR sphere map generation failed: WebGPU map generation failed.',
    })
    render(<PbrSpherePanel project={makeProject()} workspace={workspace} />)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/PBR sphere map generation failed/)
    expect(mocks.setMaps).not.toHaveBeenCalled()
  })
})
