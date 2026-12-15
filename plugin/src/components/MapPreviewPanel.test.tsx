// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MaterialProject } from '../graph/types'
import { MapPreviewPanel } from './MapPreviewPanel'

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  renderProject: vi.fn(),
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
  mocks.renderProject.mockReset()
  mocks.dispose.mockReset()
  mocks.create.mockResolvedValue({
    renderProject: mocks.renderProject,
    dispose: mocks.dispose,
  })
  mocks.renderProject.mockResolvedValue({ ok: true })
})

afterEach(() => cleanup())

function makeProject(): MaterialProject {
  return {
    schemaVersion: 1,
    nodes: [
      { id: 'grad', type: 'gradient', x: 0, y: 0, params: { angle: 0, scale: 1 } },
      { id: 'out1', type: 'map-output', x: 300, y: 0, params: { map: 'baseColor' } },
      { id: 'out2', type: 'map-output', x: 300, y: 100, params: { map: 'roughness' } },
    ],
    connections: [
      { id: 'c1', from: { nodeId: 'grad', portId: 'out' }, to: { nodeId: 'out1', portId: 'in' } },
      { id: 'c2', from: { nodeId: 'grad', portId: 'out' }, to: { nodeId: 'out2', portId: 'in' } },
    ],
    exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
  }
}

describe('MapPreviewPanel', () => {
  it('creates a renderer and renders the first map output', async () => {
    const project = makeProject()
    render(<MapPreviewPanel project={project} workspace={workspace} />)

    expect(screen.getByLabelText('Selected map preview')).toBeTruthy()
    expect(screen.getByLabelText('Preview map')).toHaveProperty('value', 'out1')
    await waitFor(() => expect(mocks.renderProject).toHaveBeenCalledWith(project, 'out1', workspace))
    const optionValues = [...screen.getByLabelText('Preview map').querySelectorAll('option')].map(
      (option) => option.value,
    )
    expect(optionValues).toEqual(['out1', 'out2'])
  })

  it('switches selected map and re-renders when the project changes', async () => {
    const project = makeProject()
    const view = render(<MapPreviewPanel project={project} workspace={workspace} />)
    await waitFor(() => expect(mocks.renderProject).toHaveBeenCalledTimes(1))

    fireEvent.change(screen.getByLabelText('Preview map'), { target: { value: 'out2' } })
    await waitFor(() =>
      expect(mocks.renderProject).toHaveBeenLastCalledWith(project, 'out2', workspace),
    )

    const updated = makeProject()
    updated.nodes[0].params.angle = 90
    view.rerender(<MapPreviewPanel project={updated} workspace={workspace} />)
    await waitFor(() =>
      expect(mocks.renderProject).toHaveBeenLastCalledWith(updated, 'out2', workspace),
    )
  })

  it('shows renderer validation/render errors and disposes on unmount', async () => {
    mocks.renderProject.mockResolvedValue({
      ok: false,
      error: 'Could not read "/PolyHaven/rock_face_03/metadata.json": not found',
    })
    const view = render(<MapPreviewPanel project={makeProject()} workspace={workspace} />)
    expect((await screen.findByRole('alert')).textContent).toContain('metadata.json')
    view.unmount()
    expect(mocks.dispose).toHaveBeenCalledTimes(1)
  })

  it('shows initialization failures with no fallback message', async () => {
    mocks.create.mockRejectedValueOnce(new Error('WebGPU is not available. No fallback.'))
    render(<MapPreviewPanel project={makeProject()} workspace={workspace} />)
    expect((await screen.findByRole('alert')).textContent).toMatch(/No fallback/)
  })

  it('shows a hint when there are no map outputs', async () => {
    const project = makeProject()
    project.nodes = project.nodes.filter((node) => node.type !== 'map-output')
    project.connections = []
    render(<MapPreviewPanel project={project} workspace={workspace} />)
    expect(screen.getByText('Add a Map Output node to preview a map.')).toBeTruthy()
    await waitFor(() => {
      expect(screen.queryByLabelText('Preview map')).toBeNull()
    })
    expect(mocks.renderProject).not.toHaveBeenCalled()
  })
})
