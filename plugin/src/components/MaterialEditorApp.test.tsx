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
  readonly files = new Map<string, string>()
  requestFiles?: SessionBridge['requestFiles']
  readFile: SessionBridge['readFile'] = vi.fn(
    async (path: string, encoding: 'utf8' | 'binary' = 'utf8') => {
      const text = path === this.file.path ? this.text : this.files.get(path)
      if (text === undefined) throw new Error(`Workspace file not found: ${path}`)
      if (encoding === 'binary') {
        return {
          path,
          version: this.version,
          bytes: new TextEncoder().encode(text).buffer as ArrayBuffer,
        }
      }
      return { path, version: this.version, text }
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
        type: 'material-output',
        x: 300,
        y: 20,
        params: {},
      },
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

const METADATA_PATH = '/PolyHaven/rock_face_03/metadata.json'
const VALID_METADATA = JSON.stringify({
  selection: {
    maps: [
      { key: 'Diffuse', file: 'rock_face_03_diff_2k.jpg' },
      { key: 'nor_gl', file: 'rock_face_03_nor_gl_2k.jpg' },
    ],
  },
})

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function pickMaterialButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: 'Pick material…' }) as HTMLButtonElement
}

describe('MaterialEditorApp graph editor', () => {
  it('renders a saved graph instead of the raw JSON placeholder', async () => {
    await renderEditor(makeProject())
    expect(screen.getByText('Material Input')).toBeTruthy()
    expect(screen.getByText('Material Output')).toBeTruthy()
    expect(screen.getByText('No graph issues.')).toBeTruthy()
    expect(screen.getByLabelText('Export resolution')).toHaveProperty('value', '2k')
    expect(screen.getByLabelText('Export format')).toHaveProperty('value', 'jpg')
    expect(screen.getByText(/mat\.diffuse → out\.baseColor/)).toBeTruthy()
    expect(document.querySelector('textarea')).toBeNull()
  })

  it('renders the ready editor without an application header, title, path, or status pill', async () => {
    await renderEditor(makeProject())
    expect(document.querySelector('header.app-header')).toBeNull()
    expect(document.querySelector('header')).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Exo Material' })).toBeNull()
    expect(screen.queryByText('/materials/rock.material.json')).toBeNull()
    expect(screen.queryByText('Saved')).toBeNull()
    expect(screen.queryByText('Unsaved changes')).toBeNull()
  })


  it('adds a node, edits a parameter, saves and updates dirty state', async () => {
    const { bridge, session } = await renderEditor('')
    fireEvent.change(screen.getByLabelText('Node type to add'), { target: { value: 'noise' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add node' }))

    const card = await waitFor(() => {
      const element = document.querySelector('[data-node-id="node-2"]')
      if (!element) throw new Error('Node card not rendered')
      return element as HTMLElement
    })
    expect(within(card).getByText('Noise')).toBeTruthy()
    expect(session.getState().dirty).toBe(true)
    expect(projectFromSession(session).nodes[1]).toMatchObject({
      id: 'node-2',
      type: 'noise',
      x: 320,
      y: 60,
    })

    const scaleInput = within(card).getByLabelText('Scale')
    fireEvent.change(scaleInput, { target: { value: '16' } })
    expect(projectFromSession(session).nodes[1].params.scale).toBe(16)

    const saveContent = await bridge.emitSaveRequest()
    expect('text' in saveContent && saveContent.text).toContain('"scale": 16')
    expect('text' in saveContent && saveContent.text).toContain('"material-output"')
    act(() => bridge.emitSaveResult({ ok: true, version: 'v2' }))
    await waitFor(() => expect(session.getState().dirty).toBe(false))
    expect(screen.queryByText('Saved')).toBeNull()
    expect(screen.queryByText('Unsaved changes')).toBeNull()
  })

  it('connects a valid output to an input and removes the connection', async () => {
    const project = makeProject()
    project.connections = []
    const { session } = await renderEditor(project)

    fireEvent.click(screen.getByRole('button', { name: 'mat output diffuse' }))
    expect(screen.getByText(/Connecting from mat \(diffuse\)/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'out input baseColor' }))

    expect(projectFromSession(session).connections).toHaveLength(1)
    expect(screen.getByText('No graph issues.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Remove connection connection-1' }))
    expect(projectFromSession(session).connections).toEqual([])
    expect(screen.getByText(/Required input "Base Color \/ Diffuse"/)).toBeTruthy()
  })

  it('shows a default Material Output node for a blank project', async () => {
    const { session } = await renderEditor('')
    expect(screen.getByText('Material Output')).toBeTruthy()
    expect(projectFromSession(session).nodes).toHaveLength(1)
    expect(projectFromSession(session).nodes[0].type).toBe('material-output')
    expect(session.getState().dirty).toBe(false)
    expect(screen.getByText(/Required input "Base Color \/ Diffuse"/)).toBeTruthy()
  })

  it('leaves a legacy saved project unchanged with an unsupported node error', async () => {
    const legacy: MaterialProject = {
      schemaVersion: 1,
      nodes: [
        { id: 'mat', type: 'material', x: 10, y: 20, params: { folder: '/rocks' } },
        { id: 'legacy', type: 'map-output', x: 300, y: 20, params: { map: 'baseColor' } },
      ],
      connections: [
        {
          id: 'connection-1',
          from: { nodeId: 'mat', portId: 'diffuse' },
          to: { nodeId: 'legacy', portId: 'in' },
        },
      ],
      exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
    }
    const { session } = await renderEditor(legacy)
    expect(projectFromSession(session)).toEqual(legacy)
    expect(session.getState().dirty).toBe(false)
    expect(screen.getByText('Unknown: map-output')).toBeTruthy()
    expect(screen.getByText(/has unknown type "map-output"/)).toBeTruthy()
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

  it('renders Pick material beside the Material folder input and keeps manual entry working', async () => {
    const { session } = await renderEditor(makeProject())
    const input = screen.getByLabelText('Material folder')
    const button = pickMaterialButton()

    expect(input.closest('.node-param')?.contains(button)).toBe(true)
    expect(input).toHaveProperty('disabled', false)

    fireEvent.change(input, { target: { value: '/manual/rocks' } })
    expect(projectFromSession(session).nodes[0].params.folder).toBe('/manual/rocks')
    expect(session.getState().dirty).toBe(true)
  })

  it('picks a material folder from metadata.json and marks the project dirty', async () => {
    const { bridge, session } = await renderEditor(makeProject())
    bridge.requestFiles = vi.fn(async () => [METADATA_PATH])
    bridge.files.set(METADATA_PATH, VALID_METADATA)

    fireEvent.click(pickMaterialButton())

    await waitFor(() => {
      expect(projectFromSession(session).nodes[0].params.folder).toBe('/PolyHaven/rock_face_03')
    })
    expect(bridge.requestFiles).toHaveBeenCalledWith({ multiple: false })
    expect(screen.getByLabelText('Material folder')).toHaveProperty(
      'value',
      '/PolyHaven/rock_face_03',
    )
    expect(session.getState().dirty).toBe(true)
    const saved = projectFromSession(session)
    expect(saved.schemaVersion).toBe(1)
    expect(saved.nodes[0].params).toEqual({ folder: '/PolyHaven/rock_face_03' })
  })

  it('leaves the project unchanged when the material picker is cancelled', async () => {
    const { bridge, session } = await renderEditor(makeProject())
    const picker = deferred<string[]>()
    bridge.requestFiles = vi.fn(() => picker.promise)
    const before = session.getState()

    fireEvent.click(pickMaterialButton())
    expect(pickMaterialButton()).toHaveProperty('disabled', true)
    await act(async () => {
      picker.resolve([])
    })
    await waitFor(() => expect(pickMaterialButton()).toHaveProperty('disabled', false))

    expect(session.getState().content).toBe(before.content)
    expect(session.getState().dirty).toBe(false)
    expect(projectFromSession(session).nodes[0].params.folder).toBe('/rocks')
  })

  it('rejects a non-metadata selection with an actionable error', async () => {
    const { bridge, session } = await renderEditor(makeProject())
    const before = session.getState()
    bridge.requestFiles = vi.fn(async () => [
      '/PolyHaven/rock_face_03/rock_face_03_diff_2k.jpg',
    ])

    fireEvent.click(pickMaterialButton())

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/metadata\.json/)
    expect(session.getState().content).toBe(before.content)
    expect(session.getState().dirty).toBe(false)
    expect(projectFromSession(session).nodes[0].params.folder).toBe('/rocks')
  })

  it('rejects invalid material metadata without changing the folder', async () => {
    const { bridge, session } = await renderEditor(makeProject())
    const before = session.getState()
    bridge.requestFiles = vi.fn(async () => [METADATA_PATH])
    bridge.files.set(METADATA_PATH, '{ not json')

    fireEvent.click(pickMaterialButton())

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/not valid JSON/)
    expect(session.getState().content).toBe(before.content)
    expect(projectFromSession(session).nodes[0].params.folder).toBe('/rocks')
  })

  it('rejects metadata without usable maps without changing the folder', async () => {
    const { bridge, session } = await renderEditor(makeProject())
    const before = session.getState()
    bridge.requestFiles = vi.fn(async () => [METADATA_PATH])
    bridge.files.set(METADATA_PATH, JSON.stringify({ selection: { maps: [] } }))

    fireEvent.click(pickMaterialButton())

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/no usable map entries/)
    expect(session.getState().content).toBe(before.content)
    expect(projectFromSession(session).nodes[0].params.folder).toBe('/rocks')
  })

  it('reports picker permission denial while manual folder entry stays usable', async () => {
    const { bridge, session } = await renderEditor(makeProject())
    bridge.requestFiles = vi.fn(async () => {
      throw Object.assign(new Error('denied'), { code: 'permission-denied' })
    })

    fireEvent.click(pickMaterialButton())

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/permission/i)
    expect(alert.textContent).toMatch(/manually/i)
    expect(projectFromSession(session).nodes[0].params.folder).toBe('/rocks')

    const input = screen.getByLabelText('Material folder')
    expect(input).toHaveProperty('disabled', false)
    fireEvent.change(input, { target: { value: '/manual/rocks' } })
    expect(projectFromSession(session).nodes[0].params.folder).toBe('/manual/rocks')
  })

  it('reports an unavailable picker while manual folder entry stays usable', async () => {
    const { session } = await renderEditor(makeProject())

    fireEvent.click(pickMaterialButton())

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/not available/i)
    expect(alert.textContent).toMatch(/manually/i)
    expect(projectFromSession(session).nodes[0].params.folder).toBe('/rocks')

    const input = screen.getByLabelText('Material folder')
    fireEvent.change(input, { target: { value: '/manual/rocks' } })
    expect(projectFromSession(session).nodes[0].params.folder).toBe('/manual/rocks')
  })

  it('does not duplicate a material picker request while one is pending', async () => {
    const { bridge, session } = await renderEditor(makeProject())
    const picker = deferred<string[]>()
    bridge.requestFiles = vi.fn(() => picker.promise)
    bridge.files.set(METADATA_PATH, VALID_METADATA)

    const button = pickMaterialButton()
    fireEvent.click(button)
    await waitFor(() => expect(bridge.requestFiles).toHaveBeenCalledTimes(1))
    expect(button).toHaveProperty('disabled', true)
    fireEvent.click(button)
    fireEvent.click(button)
    expect(bridge.requestFiles).toHaveBeenCalledTimes(1)

    await act(async () => {
      picker.resolve([METADATA_PATH])
    })
    await waitFor(() => {
      expect(projectFromSession(session).nodes[0].params.folder).toBe('/PolyHaven/rock_face_03')
    })
  })

  it('ignores a picker result when the target node was deleted while pending', async () => {
    const { bridge, session } = await renderEditor(makeProject())
    const picker = deferred<string[]>()
    bridge.requestFiles = vi.fn(() => picker.promise)
    bridge.files.set(METADATA_PATH, VALID_METADATA)

    fireEvent.click(pickMaterialButton())
    await waitFor(() => expect(bridge.requestFiles).toHaveBeenCalledTimes(1))
    fireEvent.click(screen.getByRole('button', { name: 'Delete mat' }))
    const before = session.getState().content

    await act(async () => {
      picker.resolve([METADATA_PATH])
    })

    expect(projectFromSession(session).nodes.map((node) => node.id)).toEqual(['out'])
    expect(session.getState().content).toBe(before)
  })

  it('shows the boot heading and alert when no session is supplied', () => {
    render(<MaterialEditorApp />)
    expect(screen.getByRole('heading', { name: 'Exo Material' })).toBeTruthy()
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toBe('Material editor session is unavailable.')
    expect(document.querySelector('.editor-layout')).toBeNull()
  })

  it('shows the boot heading and alert when a boot error is supplied', () => {
    render(<MaterialEditorApp bootError="Failed to boot material editor." />)
    expect(screen.getByRole('heading', { name: 'Exo Material' })).toBeTruthy()
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toBe('Failed to boot material editor.')
    expect(document.querySelector('.editor-layout')).toBeNull()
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
    exportMocks.create.mockResolvedValue({
      renderMapPixels: vi.fn(),
      dispose: exportMocks.dispose,
    })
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

    fireEvent.click(screen.getByRole('button', { name: 'Export maps' }))
    expect(
      await screen.findByText('Exported 6 maps and metadata.json to /materials/rock.'),
    ).toBeTruthy()
    expect(exportMocks.exportMaterialProject).toHaveBeenCalledWith(
      expect.objectContaining({
        project: expect.objectContaining({
          nodes: expect.arrayContaining([
            expect.objectContaining({ type: 'material-output' }),
          ]),
        }),
        renderer: expect.objectContaining({ renderMapPixels: expect.any(Function) }),
      }),
    )
    expect(exportMocks.dispose).toHaveBeenCalledTimes(1)
    expect(session.getState().dirty).toBe(false)
    expect(session.getState().content).toBe(initialContent)
  })
})
