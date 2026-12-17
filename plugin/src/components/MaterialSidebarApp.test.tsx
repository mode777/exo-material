// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { serializeProject } from '../graph/project'
import type { MaterialProject } from '../graph/types'
import type {
  ActiveEditorInfo,
  MaterialStateSnapshot,
  PanelBridge,
} from '../panelBridge'
import { MaterialSidebarApp } from './MaterialSidebarApp'

const exportMocks = vi.hoisted(() => ({
  create: vi.fn(),
  dispose: vi.fn(),
  exportMaterialProject: vi.fn(),
}))

vi.mock('../webgpu/previewRenderer', () => ({
  WebGpuPreviewRenderer: {
    create: vi.fn(async () => ({
      renderProject: vi.fn(async () => ({ ok: true })),
      renderSphere: vi.fn(async () => ({ ok: true })),
      dispose: vi.fn(),
    })),
  },
}))

vi.mock('../webgpu/mapExporter', () => ({
  WebGpuExportRenderer: { create: exportMocks.create },
}))

vi.mock('../export/exportMaterial', () => ({
  exportMaterialProject: exportMocks.exportMaterialProject,
}))

function makeProject(): MaterialProject {
  return {
    schemaVersion: 1,
    nodes: [
      { id: 'mat', type: 'material', x: 10, y: 20, params: { folder: '/rocks' } },
      { id: 'out', type: 'material-output', x: 300, y: 20, params: {} },
    ],
    connections: [
      {
        id: 'connection-1',
        from: { nodeId: 'mat', portId: 'diffuse' },
        to: { nodeId: 'out', portId: 'baseColor' },
      },
    ],
    exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
  }
}

class FakePanelBridge implements PanelBridge {
  active: ActiveEditorInfo | null = {
    instanceId: 'editor-1',
    path: '/materials/rock.material.json',
  }
  error: string | null = null
  readonly activeListeners = new Set<(active: ActiveEditorInfo | null) => void>()
  readonly stateListeners = new Set<(snapshot: MaterialStateSnapshot) => void>()
  readonly errorListeners = new Set<(message: string) => void>()
  requestState = vi.fn()
  sendExportSettings = vi.fn()
  readonly workspace = {
    readText: vi.fn(async (path: string) => ({ path, version: 'v1', text: '{}' })),
    readBinary: vi.fn(async (path: string) => ({
      path,
      version: 'v1',
      bytes: new ArrayBuffer(0),
    })),
  }
  readonly writer = {
    ensureDirectory: vi.fn(async () => undefined),
    writeFile: vi.fn(async (path: string) => ({ path, version: 'v1' })),
  }

  getActiveEditor() {
    return this.active
  }

  subscribeActiveEditor(listener: (active: ActiveEditorInfo | null) => void) {
    this.activeListeners.add(listener)
    return () => this.activeListeners.delete(listener)
  }

  subscribeState(listener: (snapshot: MaterialStateSnapshot) => void) {
    this.stateListeners.add(listener)
    return () => this.stateListeners.delete(listener)
  }

  subscribeError(listener: (message: string) => void) {
    this.errorListeners.add(listener)
    return () => this.errorListeners.delete(listener)
  }

  getError() {
    return this.error
  }

  dispose() {
    this.activeListeners.clear()
    this.stateListeners.clear()
    this.errorListeners.clear()
  }

  emitActive(active: ActiveEditorInfo | null) {
    this.active = active
    for (const listener of [...this.activeListeners]) listener(active)
  }

  emitState(snapshot: MaterialStateSnapshot) {
    for (const listener of [...this.stateListeners]) listener(snapshot)
  }

  emitError(message: string) {
    this.error = message
    for (const listener of [...this.errorListeners]) listener(message)
  }
}

function snapshot(
  project: MaterialProject = makeProject(),
  overrides: Partial<MaterialStateSnapshot> = {},
): MaterialStateSnapshot {
  return {
    instanceId: 'editor-1',
    path: '/materials/rock.material.json',
    content: serializeProject(project),
    revision: 1,
    ...overrides,
  }
}

beforeEach(() => {
  exportMocks.create.mockReset()
  exportMocks.dispose.mockReset()
  exportMocks.exportMaterialProject.mockReset()
  exportMocks.create.mockResolvedValue({ dispose: exportMocks.dispose })
  exportMocks.exportMaterialProject.mockResolvedValue({
    ok: true,
    folder: '/materials/rock',
    metadataPath: '/materials/rock/metadata.json',
    files: [
      {
        map: 'baseColor',
        mapLabel: 'Base Color / Diffuse',
        path: '/materials/rock/rock_diff_2k.jpg',
        width: 2048,
        height: 2048,
        format: 'jpg',
        bytes: 10,
      },
      {
        map: 'normal',
        mapLabel: 'Normal (OpenGL)',
        path: '/materials/rock/rock_nor_gl_2k.jpg',
        width: 2048,
        height: 2048,
        format: 'jpg',
        bytes: 11,
      },
      {
        map: 'roughness',
        mapLabel: 'Roughness',
        path: '/materials/rock/rock_rough_2k.jpg',
        width: 2048,
        height: 2048,
        format: 'jpg',
        bytes: 11,
      },
      {
        map: 'metalness',
        mapLabel: 'Metalness',
        path: '/materials/rock/rock_metal_2k.jpg',
        width: 2048,
        height: 2048,
        format: 'jpg',
        bytes: 11,
      },
      {
        map: 'ao',
        mapLabel: 'AO',
        path: '/materials/rock/rock_ao_2k.jpg',
        width: 2048,
        height: 2048,
        format: 'jpg',
        bytes: 11,
      },
      {
        map: 'height',
        mapLabel: 'Height / Displacement',
        path: '/materials/rock/rock_disp_2k.jpg',
        width: 2048,
        height: 2048,
        format: 'jpg',
        bytes: 11,
      },
    ],
  })
})

afterEach(() => cleanup())

describe('MaterialSidebarApp', () => {
  it('renders the five panel sections and excludes connections and WebGPU diagnostics', () => {
    const bridge = new FakePanelBridge()
    render(<MaterialSidebarApp bridge={bridge} />)
    act(() => bridge.emitState(snapshot()))

    expect(screen.getByLabelText('Map preview')).toBeTruthy()
    expect(screen.getByLabelText('PBR sphere preview')).toBeTruthy()
    expect(screen.getByLabelText('Graph validation')).toBeTruthy()
    expect(screen.getByLabelText('Export settings')).toBeTruthy()
    expect(screen.getByLabelText('Export maps')).toBeTruthy()
    expect(screen.getByText('No graph issues.')).toBeTruthy()

    expect(screen.queryByText('Connections')).toBeNull()
    expect(screen.queryByRole('button', { name: /Remove connection/ })).toBeNull()
    expect(screen.queryByLabelText('WebGPU status')).toBeNull()
    expect(screen.queryByLabelText('WebGPU clear probe canvas')).toBeNull()
    expect(screen.queryByText(/adapter/i)).toBeNull()
    expect(screen.queryByText(/vendor/i)).toBeNull()
    expect(screen.queryByText(/architecture/i)).toBeNull()
  })

  it('shows the no-active-material-editor state and no material sections', () => {
    const bridge = new FakePanelBridge()
    bridge.active = null
    render(<MaterialSidebarApp bridge={bridge} />)
    expect(screen.getByText(/No active material editor/)).toBeTruthy()
    expect(screen.queryByLabelText('Map preview')).toBeNull()
    expect(screen.queryByLabelText('PBR sphere preview')).toBeNull()
    expect(screen.queryByLabelText('Export maps')).toBeNull()
    expect(bridge.requestState).not.toHaveBeenCalled()
  })

  it('requests state on mount and reflects live unsaved snapshots and validation', async () => {
    const bridge = new FakePanelBridge()
    render(<MaterialSidebarApp bridge={bridge} />)
    expect(bridge.requestState).toHaveBeenCalledWith('editor-1')

    const unsaved = makeProject()
    unsaved.nodes = [{ id: 'grad', type: 'gradient', x: 0, y: 0, params: { angle: 0, scale: 1 } }]
    unsaved.connections = []
    act(() =>
      bridge.emitState(
        snapshot(unsaved, { content: serializeProject(unsaved), revision: 1 }),
      ),
    )
    expect(await screen.findByText(/Required input|Graph has no Material Output|missing/i)).toBeTruthy()

    const valid = makeProject()
    act(() =>
      bridge.emitState(
        snapshot(valid, { content: serializeProject(valid), revision: 2 }),
      ),
    )
    await waitFor(() => expect(screen.getByText('No graph issues.')).toBeTruthy())
  })

  it('ignores non-active snapshots, stale revisions and follows active editor switches', () => {
    const bridge = new FakePanelBridge()
    render(<MaterialSidebarApp bridge={bridge} />)
    act(() => bridge.emitState(snapshot(makeProject(), { revision: 3 })))
    expect(screen.getByLabelText('Export settings')).toBeTruthy()

    const other = makeProject()
    other.exportSettings.resolution = '4k'
    act(() =>
      bridge.emitState(
        snapshot(other, {
          instanceId: 'editor-2',
          content: serializeProject(other),
          revision: 1,
        }),
      ),
    )
    expect(screen.getByLabelText('Export resolution')).toHaveProperty('value', '2k')

    act(() => bridge.emitState(snapshot(makeProject(), { revision: 2 })))
    expect(screen.getByLabelText('Export resolution')).toHaveProperty('value', '2k')

    act(() =>
      bridge.emitActive({ instanceId: 'editor-2', path: '/materials/other.material.json' }),
    )
    expect(bridge.requestState).toHaveBeenLastCalledWith('editor-2')
    expect(screen.queryByLabelText('Export settings')).toBeNull()

    act(() =>
      bridge.emitState(
        snapshot(other, {
          instanceId: 'editor-2',
          path: '/materials/other.material.json',
          content: serializeProject(other),
          revision: 1,
        }),
      ),
    )
    expect(screen.getByLabelText('Export resolution')).toHaveProperty('value', '4k')

    act(() => bridge.emitActive(null))
    expect(screen.getByText(/No active material editor/)).toBeTruthy()
  })

  it('sends export-settings changes to the active editor instance', () => {
    const bridge = new FakePanelBridge()
    render(<MaterialSidebarApp bridge={bridge} />)
    act(() => bridge.emitState(snapshot()))

    fireEvent.change(screen.getByLabelText('Export resolution'), { target: { value: '4k' } })
    fireEvent.change(screen.getByLabelText('Export format'), { target: { value: 'png' } })
    expect(bridge.sendExportSettings).toHaveBeenCalledWith('editor-1', { resolution: '4k' })
    expect(bridge.sendExportSettings).toHaveBeenCalledWith('editor-1', { format: 'png' })
  })

  it('exports the live project through the panel workspace without editing it', async () => {
    const bridge = new FakePanelBridge()
    render(<MaterialSidebarApp bridge={bridge} />)
    const project = makeProject()
    project.exportSettings.resolution = '4k'
    const liveSnapshot = snapshot(project, { content: serializeProject(project), revision: 4 })
    act(() => bridge.emitState(liveSnapshot))

    fireEvent.click(screen.getByRole('button', { name: 'Export maps' }))
    expect(
      await screen.findByText('Exported 6 maps and metadata.json to /materials/rock.'),
    ).toBeTruthy()
    expect(exportMocks.exportMaterialProject).toHaveBeenCalledWith(
      expect.objectContaining({
        project,
        projectPath: '/materials/rock.material.json',
        workspace: bridge.workspace,
        writer: bridge.writer,
      }),
    )
    expect(bridge.sendExportSettings).not.toHaveBeenCalled()
    expect(liveSnapshot.content).toBe(serializeProject(project))
  })

  it('shows bridge capability errors and snapshot parse errors', () => {
    const bridge = new FakePanelBridge()
    let view = render(<MaterialSidebarApp bridge={bridge} />)
    act(() => bridge.emitError('This Exo shell does not support plugin-local events.'))
    expect(screen.getByRole('alert').textContent).toMatch(/does not support plugin-local events/)
    view.unmount()

    const invalid = new FakePanelBridge()
    invalid.active = { instanceId: 'editor-1', path: '/materials/rock.material.json' }
    view = render(<MaterialSidebarApp bridge={invalid} />)
    act(() =>
      invalid.emitState({
        instanceId: 'editor-1',
        path: '/materials/rock.material.json',
        content: '{ not json',
        revision: 1,
      }),
    )
    expect(screen.getByRole('alert').textContent).toMatch(/not valid JSON/)
    expect(screen.queryByLabelText('Map preview')).toBeNull()
    view.unmount()
  })
})
