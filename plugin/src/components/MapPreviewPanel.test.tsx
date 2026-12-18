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
      {
        id: 'ramp',
        type: 'color-ramp',
        x: 0,
        y: 0,
        params: { low: '#000000', high: '#808080', midpoint: 0.5 },
      },
      { id: 'grad', type: 'gradient', x: 0, y: 100, params: { angle: 0, scale: 1 } },
      { id: 'out', type: 'material-output', x: 300, y: 0, params: {} },
    ],
    connections: [
      { id: 'c1', from: { nodeId: 'ramp', portId: 'out' }, to: { nodeId: 'out', portId: 'baseColor' } },
      { id: 'c2', from: { nodeId: 'grad', portId: 'out' }, to: { nodeId: 'out', portId: 'roughness' } },
    ],
    exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
  }
}

describe('MapPreviewPanel', () => {
  it('creates a renderer and renders the first connected Material Output map', async () => {
    const project = makeProject()
    render(<MapPreviewPanel project={project} workspace={workspace} />)

    expect(screen.getByLabelText('Selected map preview')).toBeTruthy()
    expect(screen.getByLabelText('Preview map')).toHaveProperty('value', 'baseColor')
    await waitFor(() => expect(mocks.renderProject).toHaveBeenCalledWith(project, 'baseColor', workspace))
    const optionValues = [...screen.getByLabelText('Preview map').querySelectorAll('option')].map(
      (option) => option.value,
    )
    expect(optionValues).toEqual(['baseColor', 'roughness'])
  })

  it('does not offer unconnected map ports', async () => {
    const project = makeProject()
    project.connections = project.connections.filter(
      (connection) => connection.to.portId !== 'roughness',
    )
    render(<MapPreviewPanel project={project} workspace={workspace} />)
    const optionValues = [...screen.getByLabelText('Preview map').querySelectorAll('option')].map(
      (option) => option.value,
    )
    expect(optionValues).toEqual(['baseColor'])
  })

  it('switches selected map and re-renders when the project changes', async () => {
    const project = makeProject()
    const view = render(<MapPreviewPanel project={project} workspace={workspace} />)
    await waitFor(() => expect(mocks.renderProject).toHaveBeenCalledTimes(1))

    fireEvent.change(screen.getByLabelText('Preview map'), { target: { value: 'roughness' } })
    await waitFor(() =>
      expect(mocks.renderProject).toHaveBeenLastCalledWith(project, 'roughness', workspace),
    )

    const updated = makeProject()
    updated.nodes[0].params.high = '#ffffff'
    view.rerender(<MapPreviewPanel project={updated} workspace={workspace} />)
    await waitFor(() =>
      expect(mocks.renderProject).toHaveBeenLastCalledWith(updated, 'roughness', workspace),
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

  it('shows a hint when no Material Output map is connected', async () => {
    const project = makeProject()
    project.connections = []
    render(<MapPreviewPanel project={project} workspace={workspace} />)
    expect(
      screen.getByText('Connect a Material Output map to preview a map.'),
    ).toBeTruthy()
    await waitFor(() => {
      expect(screen.queryByLabelText('Preview map')).toBeNull()
    })
    expect(mocks.renderProject).not.toHaveBeenCalled()
  })

  it('offers material-supplied output slots as preview maps', async () => {
    const project: MaterialProject = {
      schemaVersion: 1,
      nodes: [
        {
          id: 'mat',
          type: 'material',
          x: 0,
          y: 0,
          params: { folder: '/rocks' },
        },
        {
          id: 'compose',
          type: 'compose-material',
          x: 120,
          y: 0,
          params: {},
        },
        { id: 'out', type: 'material-output', x: 300, y: 0, params: {} },
      ],
      connections: [
        {
          id: 'c1',
          from: { nodeId: 'mat', portId: 'diffuse' },
          to: { nodeId: 'compose', portId: 'baseColor' },
        },
        {
          id: 'c2',
          from: { nodeId: 'mat', portId: 'roughness' },
          to: { nodeId: 'compose', portId: 'roughness' },
        },
        {
          id: 'c3',
          from: { nodeId: 'compose', portId: 'material' },
          to: { nodeId: 'out', portId: 'material' },
        },
      ],
      exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
    }
    render(<MapPreviewPanel project={project} workspace={workspace} />)
    const optionValues = [...screen.getByLabelText('Preview map').querySelectorAll('option')].map(
      (option) => option.value,
    )
    expect(optionValues).toEqual(['baseColor', 'roughness'])
    await waitFor(() => expect(mocks.renderProject).toHaveBeenCalledWith(project, 'baseColor', workspace))
  })
})
