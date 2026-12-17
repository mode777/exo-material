// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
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
      { id: 'c1', from: { nodeId: 'grad', portId: 'out' }, to: { nodeId: 'out', portId: 'roughness' } },
    ],
    exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
  }
}

describe('PbrSpherePanel', () => {
  it('creates a renderer and renders the sphere for the project', async () => {
    const project = makeProject()
    render(<PbrSpherePanel project={project} workspace={workspace} />)
    expect(screen.getByLabelText('PBR sphere preview canvas')).toBeTruthy()
    await waitFor(() => expect(mocks.renderSphere).toHaveBeenCalledWith(project, workspace))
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
    expect(mocks.renderSphere).toHaveBeenLastCalledWith(updated, workspace)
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
})
