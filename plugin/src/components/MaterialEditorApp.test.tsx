// @vitest-environment jsdom
import type {
  DisposeReason,
  FileChangedPayload,
  SaveContent,
  SaveResult,
  ShellErrorPayload,
} from '@exo/plugin-sdk'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseProjectText, serializeProject } from '../graph/project'
import type { MaterialProject } from '../graph/types'
import { MaterialEditorSession, type SessionBridge } from '../session'
import { MaterialEditorApp } from './MaterialEditorApp'

const exportMocks = vi.hoisted(() => ({
  create: vi.fn(),
  dispose: vi.fn(),
  exportMaterialProject: vi.fn(),
}))

vi.mock('../webgpu/probe', () => ({
  probeWebGpu: vi.fn(async () => ({
    result: { ok: true, stage: 'done', message: 'WebGPU probe mocked' },
    dispose: vi.fn(),
  })),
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

afterEach(() => cleanup())

class FakeBridge implements SessionBridge {
  readonly file = { path: '/materials/rock.material.json', version: 'v1' }
  text: string
  version = 'v1'
  readFile: SessionBridge['readFile'] = vi.fn(
    async (path: string, encoding: 'utf8' | 'binary' = 'utf8') => {
      if (encoding === 'binary') {
        return {
          path,
          version: this.version,
          bytes: new TextEncoder().encode(this.text).buffer as ArrayBuffer,
        }
      }
      return { path, version: this.version, text: this.text }
    },
  ) as unknown as SessionBridge['readFile']
  setDirty = vi.fn<(dirty: boolean) => void>()
  private saveHandlers: Array<(request: { id: string }) => SaveContent | Promise<SaveContent>> = []
  private saveResultListeners: Array<(result: SaveResult) => void> = []
  private fileChangedListeners: Array<(change: FileChangedPayload) => void> = []
  private disposeListeners: Array<(reason: DisposeReason) => void> = []
  private errorListeners: Array<(error: ShellErrorPayload) => void> = []

  constructor(initial: string) {
    this.text = initial
  }

  onSaveRequest(handler: (request: { id: string }) => SaveContent | Promise<SaveContent>) {
    this.saveHandlers.push(handler)
    return () => {
      this.saveHandlers = this.saveHandlers.filter((item) => item !== handler)
    }
  }

  onSaveResult(listener: (result: SaveResult) => void) {
    this.saveResultListeners.push(listener)
    return () => {
      this.saveResultListeners = this.saveResultListeners.filter((item) => item !== listener)
    }
  }

  onFileChanged(listener: (change: FileChangedPayload) => void) {
    this.fileChangedListeners.push(listener)
    return () => {
      this.fileChangedListeners = this.fileChangedListeners.filter((item) => item !== listener)
    }
  }

  onDispose(listener: (reason: DisposeReason) => void) {
    this.disposeListeners.push(listener)
    return () => {
      this.disposeListeners = this.disposeListeners.filter((item) => item !== listener)
    }
  }

  onError(listener: (error: ShellErrorPayload) => void) {
    this.errorListeners.push(listener)
    return () => {
      this.errorListeners = this.errorListeners.filter((item) => item !== listener)
    }
  }

  emitSaveRequest(): SaveContent | Promise<SaveContent> {
    const handler = this.saveHandlers.at(-1)
    if (!handler) throw new Error('No save handler registered')
    return handler({ id: 'save-1' })
  }

  emitSaveResult(result: SaveResult): void {
    for (const listener of [...this.saveResultListeners]) listener(result)
  }

  emitFileChanged(change: FileChangedPayload): void {
    for (const listener of [...this.fileChangedListeners]) listener(change)
  }

  emitDispose(reason: DisposeReason): void {
    for (const listener of [...this.disposeListeners]) listener(reason)
  }

  emitError(error: ShellErrorPayload): void {
    for (const listener of [...this.errorListeners]) listener(error)
  }
}

function makeProject(): MaterialProject {
  return {
    schemaVersion: 1,
    nodes: [
      {
        id: 'mat',
        type: 'material',
        x: 10,
        y: 20,
        params: { folder: '/rocks' },
      },
      {
        id: 'out',
        type: 'map-output',
        x: 300,
        y: 20,
        params: { map: 'baseColor' },
      },
    ],
    connections: [
      {
        id: 'connection-1',
        from: { nodeId: 'mat', portId: 'diffuse' },
        to: { nodeId: 'out', portId: 'in' },
      },
    ],
    exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
  }
}

async function renderEditor(initial: string | MaterialProject) {
  const text = typeof initial === 'string' ? initial : serializeProject(initial)
  const bridge = new FakeBridge(text)
  const session = new MaterialEditorSession(bridge)
  await session.start()
  const view = render(<MaterialEditorApp session={session} />)
  return { bridge, session, ...view }
}

function projectFromSession(session: MaterialEditorSession): MaterialProject {
  const parsed = parseProjectText(session.getState().content)
  if (!parsed.ok) throw new Error(parsed.error)
  return parsed.project
}

describe('MaterialEditorApp graph editor', () => {
  it('renders a saved graph instead of the raw JSON placeholder', async () => {
    await renderEditor(makeProject())
    expect(screen.getByText('Material Input')).toBeTruthy()
    expect(screen.getByText('Map Output')).toBeTruthy()
    expect(screen.getByText('No graph issues.')).toBeTruthy()
    expect(screen.getByLabelText('Export resolution')).toHaveProperty('value', '2k')
    expect(screen.getByLabelText('Export format')).toHaveProperty('value', 'jpg')
    expect(screen.getByText(/mat\.diffuse → out\.in/)).toBeTruthy()
    expect(document.querySelector('textarea')).toBeNull()
  })

  it('adds a node, edits a parameter, saves and updates dirty state', async () => {
    const { bridge, session } = await renderEditor('')
    fireEvent.change(screen.getByLabelText('Node type to add'), { target: { value: 'noise' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add node' }))

    const card = await waitFor(() => {
      const element = document.querySelector('[data-node-id="node-1"]')
      if (!element) throw new Error('Node card not rendered')
      return element as HTMLElement
    })
    expect(within(card).getByText('Noise')).toBeTruthy()
    expect(session.getState().dirty).toBe(true)
    expect(projectFromSession(session).nodes[0]).toMatchObject({ type: 'noise', x: 60, y: 60 })

    const scaleInput = within(card).getByLabelText('Scale')
    fireEvent.change(scaleInput, { target: { value: '16' } })
    expect(projectFromSession(session).nodes[0].params.scale).toBe(16)

    const saveContent = await bridge.emitSaveRequest()
    expect('text' in saveContent && saveContent.text).toContain('"scale": 16')
    act(() => bridge.emitSaveResult({ ok: true, version: 'v2' }))
    expect(await screen.findByText('Saved')).toBeTruthy()
    expect(session.getState().dirty).toBe(false)
  })

  it('connects a valid output to an input and removes the connection', async () => {
    const project = makeProject()
    project.connections = []
    const { session } = await renderEditor(project)

    fireEvent.click(screen.getByRole('button', { name: 'mat output diffuse' }))
    expect(screen.getByText(/Connecting from mat \(diffuse\)/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'out input in' }))

    expect(projectFromSession(session).connections).toHaveLength(1)
    expect(screen.getByText('No graph issues.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Remove connection connection-1' }))
    expect(projectFromSession(session).connections).toEqual([])
    expect(screen.getByText(/Required input "Input"/)).toBeTruthy()
  })

  it('rejects an incompatible connection with a visible message', async () => {
    const project: MaterialProject = {
      schemaVersion: 1,
      nodes: [
        { id: 'noise', type: 'noise', x: 0, y: 0, params: { scale: 8, octaves: 4, seed: 0 } },
        { id: 'blur', type: 'blur', x: 250, y: 0, params: { radius: 4 } },
      ],
      connections: [],
      exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
    }
    const { session } = await renderEditor(project)
    const before = session.getState().content

    fireEvent.click(screen.getByRole('button', { name: 'noise output out' }))
    fireEvent.click(screen.getByRole('button', { name: 'blur input in' }))
    expect(screen.getByRole('alert').textContent).toMatch(/Cannot connect gray output/)
    expect(session.getState().content).toBe(before)
  })

  it('drags, deletes a node and edits export settings', async () => {
    const { session } = await renderEditor(makeProject())
    const card = document.querySelector('[data-node-id="mat"]') as HTMLElement
    const header = within(card).getByTitle('Drag to move node')
    fireEvent.mouseDown(header, { button: 0, clientX: 100, clientY: 100 })
    fireEvent.mouseMove(window, { clientX: 150, clientY: 130 })
    fireEvent.mouseUp(window, { clientX: 150, clientY: 130 })
    expect(projectFromSession(session).nodes[0]).toMatchObject({ x: 60, y: 50 })

    fireEvent.click(screen.getByRole('button', { name: 'Delete out' }))
    expect(projectFromSession(session).nodes.map((node) => node.id)).toEqual(['mat'])
    expect(projectFromSession(session).connections).toEqual([])

    fireEvent.change(screen.getByLabelText('Export resolution'), { target: { value: '4k' } })
    fireEvent.change(screen.getByLabelText('Export format'), { target: { value: 'png' } })
    expect(projectFromSession(session).exportSettings).toMatchObject({
      resolution: '4k',
      format: 'png',
    })
    expect(screen.getByLabelText('JPG quality')).toHaveProperty('disabled', true)
  })

  it('reloads a clean document from an external file change', async () => {
    const { bridge } = await renderEditor(makeProject())
    const reloaded = makeProject()
    reloaded.nodes[0].params.folder = '/new-rocks'
    bridge.text = serializeProject(reloaded)
    bridge.version = 'v2'
    await act(async () => {
      bridge.emitFileChanged({ path: '/materials/rock.material.json', kind: 'changed', version: 'v2' })
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(screen.getByDisplayValue('/new-rocks')).toBeTruthy()
    })
    expect(screen.getByText('Reloaded from disk.')).toBeTruthy()
  })

  it('shows an actionable parse error for invalid project JSON', async () => {
    const { session } = await renderEditor('{ not json')
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/not valid JSON/)
    expect(document.querySelector('.node-card')).toBeNull()
    expect(document.querySelector('textarea')).toBeNull()
    expect(session.getState().content).toBe('{ not json')
  })

  it('disposes the session from the shell without crashing', async () => {
    const { bridge } = await renderEditor(makeProject())
    act(() => bridge.emitDispose('closed'))
    expect(screen.getByText('Editor closed (closed).')).toBeTruthy()
    expect(screen.getByText('Editor closed.')).toBeTruthy()
  })

  it('runs export from the sidebar without dirtying or changing the project', async () => {
    const { session } = await renderEditor(makeProject())
    const initialContent = session.getState().content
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
          map: 'roughness',
          mapLabel: 'Roughness',
          path: '/materials/rock/rock_rough_2k.jpg',
          width: 2048,
          height: 2048,
          format: 'jpg',
          bytes: 11,
        },
      ],
    })

    fireEvent.click(screen.getByRole('button', { name: 'Export maps' }))
    expect(
      await screen.findByText('Exported 2 maps and metadata.json to /materials/rock.'),
    ).toBeTruthy()
    expect(exportMocks.dispose).toHaveBeenCalledTimes(1)
    expect(session.getState().dirty).toBe(false)
    expect(session.getState().content).toBe(initialContent)
  })
})
