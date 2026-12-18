// @vitest-environment jsdom
import type {
  DisposeReason,
  EditorActivePayload,
  FileChangedPayload,
  LocalEvent,
  LocalEventTopic,
  PanelAction,
  PanelResult,
  SaveContent,
  SaveResult,
  ShellErrorPayload,
  ShellEvent,
} from '@exo/plugin-sdk'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseProjectText, serializeProject } from '../graph/project'
import type { MaterialProject } from '../graph/types'
import { validateProject } from '../graph/validate'
import {
  MATERIAL_COMMAND_TOPIC,
  MATERIAL_PANEL_ID,
  MATERIAL_STATE_REQUEST_TOPIC,
  MATERIAL_STATE_TOPIC,
  type EditorPanelClient,
} from '../panelBridge'
import { MaterialEditorSession, type SessionBridge } from '../session'
import { MaterialEditorApp } from './MaterialEditorApp'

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

async function renderEditor(initial: string | MaterialProject, editor?: EditorPanelClient) {
  const text = typeof initial === 'string' ? initial : serializeProject(initial)
  const bridge = new FakeBridge(text)
  const session = new MaterialEditorSession(bridge)
  await session.start()
  const view = render(<MaterialEditorApp session={session} editor={editor} />)
  return { bridge, session, ...view }
}

function projectFromSession(session: MaterialEditorSession): MaterialProject {
  const parsed = parseProjectText(session.getState().content)
  if (!parsed.ok) throw new Error(parsed.error)
  return parsed.project
}

function readViewport(): { x: number; y: number; zoom: number } {
  const world = document.querySelector('.graph-world') as HTMLElement | null
  if (!world) throw new Error('Graph world is not rendered')
  const match = /translate\(([^)]+)\)\s*scale\(([^)]+)\)/.exec(world.style.transform)
  if (!match) throw new Error(`Unexpected transform: ${world.style.transform}`)
  const parts = match[1]
    .split(/[,\s]+/)
    .filter(Boolean)
    .map((part) => Number.parseFloat(part))
  return {
    x: parts[0] ?? 0,
    y: parts[1] ?? 0,
    zoom: Number.parseFloat(match[2]),
  }
}

function mockCanvasRect(
  canvas: HTMLElement,
  rect: { left?: number; top?: number; width?: number; height?: number } = {},
) {
  const left = rect.left ?? 0
  const top = rect.top ?? 0
  const width = rect.width ?? 400
  const height = rect.height ?? 300
  return vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    x: left,
    y: top,
    toJSON: () => ({}),
  })
}

function dragMouse(
  target: Element,
  from: { x: number; y: number },
  to: { x: number; y: number },
  button = 0,
) {
  fireEvent.mouseDown(target, { button, clientX: from.x, clientY: from.y })
  fireEvent.mouseMove(window, { clientX: to.x, clientY: to.y })
  fireEvent.mouseUp(window, { clientX: to.x, clientY: to.y })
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

function makeAutoShowEditor(
  options: { requestPanelSupported?: boolean; requestPanelError?: Error } = {},
) {
  const activeListeners = new Set<(event: ShellEvent<EditorActivePayload>) => void>()
  const localListeners = new Map<LocalEventTopic, Set<(event: LocalEvent) => void>>()
  const requestPanel = vi.fn(
    async (panel: string, action: PanelAction): Promise<PanelResult> => {
      if (options.requestPanelError) throw options.requestPanelError
      return { panel, open: action !== 'hide' }
    },
  )
  const subscribe = vi.fn(async () => ({ seq: 1 }))
  const unsubscribe = vi.fn(() => undefined)
  const onEvent = vi.fn(
    (topic: 'editor/active', listener: (event: ShellEvent<EditorActivePayload>) => void) => {
      if (topic === 'editor/active') activeListeners.add(listener)
      return () => activeListeners.delete(listener)
    },
  )
  const editor: EditorPanelClient = {
    instanceId: 'editor-1',
    initialization: { plugin: { id: 'com.mode777.exomaterial' } },
    capabilities: {
      localEvents: true,
      editorContext: true,
      requestPanel: options.requestPanelSupported !== false,
    },
    publishLocal: vi.fn(async (topic: LocalEventTopic) => ({ topic, seq: 1 })),
    subscribeLocal: vi.fn(async (topic: LocalEventTopic) => ({ topic, seq: 1 })),
    onLocalEvent: (topic, listener) => {
      let set = localListeners.get(topic)
      if (!set) {
        set = new Set()
        localListeners.set(topic, set)
      }
      set.add(listener as (event: LocalEvent) => void)
      return () => set?.delete(listener as (event: LocalEvent) => void)
    },
    requestPanel,
    subscribe,
    unsubscribe,
    onEvent,
  }
  const emitActive = (payload: EditorActivePayload): void => {
    const event = { topic: 'editor/active', seq: 1, payload } as ShellEvent<EditorActivePayload>
    for (const listener of [...activeListeners]) listener(event)
  }
  return { editor, requestPanel, subscribe, unsubscribe, emitActive }
}

function pickMaterialButton(): HTMLButtonElement {
  return screen.getByRole('button', { name: 'Pick material…' }) as HTMLButtonElement
}

function makeSaveEditor(options: { withRequestSave?: boolean } = {}) {
  const listeners = new Map<LocalEventTopic, Set<(event: LocalEvent) => void>>()
  const requestSave = vi.fn<() => void>()
  const editor: EditorPanelClient = {
    instanceId: 'editor-1',
    capabilities: { localEvents: true, editorContext: true },
    publishLocal: vi.fn(async (topic: LocalEventTopic) => ({ topic, seq: 1 })),
    subscribeLocal: vi.fn(async (topic: LocalEventTopic) => ({ topic, seq: 1 })),
    onLocalEvent: (topic, listener) => {
      let set = listeners.get(topic)
      if (!set) {
        set = new Set()
        listeners.set(topic, set)
      }
      set.add(listener as (event: LocalEvent) => void)
      return () => set?.delete(listener as (event: LocalEvent) => void)
    },
  }
  if (options.withRequestSave !== false) {
    editor.requestSave = requestSave
  }
  return { editor, requestSave }
}

function dispatchKey(target: EventTarget, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  act(() => {
    target.dispatchEvent(event)
  })
  return event
}

describe('MaterialEditorApp graph editor', () => {
  it('renders a saved graph in the editor frame without an inline sidebar', async () => {
    await renderEditor(makeProject())
    expect(screen.getByText('Material Input')).toBeTruthy()
    expect(screen.getByText('Material Output')).toBeTruthy()
    expect(document.querySelector('.editor-frame')).toBeTruthy()
    expect(document.querySelector('.editor-sidebar')).toBeNull()
    expect(screen.queryByLabelText('Export resolution')).toBeNull()
    expect(screen.queryByLabelText('Export format')).toBeNull()
    expect(screen.queryByText('No graph issues.')).toBeNull()
    expect(screen.queryByText(/mat\.diffuse → out\.baseColor/)).toBeNull()
    expect(screen.queryByRole('button', { name: /Remove connection/ })).toBeNull()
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

  it('adds a node from a category menu, edits a parameter, saves and updates dirty state', async () => {
    const { bridge, session } = await renderEditor('')
    fireEvent.click(screen.getByRole('button', { name: 'Generator' }))
    fireEvent.click(screen.getByRole('button', { name: 'Noise' }))

    const card = await waitFor(() => {
      const element = document.querySelector('[data-node-id="node-2"]')
      if (!element) throw new Error('Node card not rendered')
      return element as HTMLElement
    })
    expect(within(card).getByText('Noise')).toBeTruthy()
    expect(session.getState().dirty).toBe(true)
    const added = projectFromSession(session)
    expect(added.schemaVersion).toBe(1)
    expect(added.nodes[1]).toMatchObject({
      id: 'node-2',
      type: 'noise',
      x: 320,
      y: 60,
      params: { scale: 8, octaves: 4, seed: 0 },
    })
    expect(screen.queryByRole('group', { name: 'Generator' })).toBeNull()

    const scaleInput = within(card).getByLabelText('Scale')
    fireEvent.change(scaleInput, { target: { value: '16' } })
    expect(projectFromSession(session).nodes[1].params.scale).toBe(16)

    const saveContent = await bridge.emitSaveRequest()
    expect('text' in saveContent && saveContent.text).toContain('"scale": 16')
    expect('text' in saveContent && saveContent.text).toContain('"material-output"')
    expect('text' in saveContent && JSON.parse(saveContent.text).schemaVersion).toBe(1)
    act(() => bridge.emitSaveResult({ ok: true, version: 'v2' }))
    await waitFor(() => expect(session.getState().dirty).toBe(false))
    expect(screen.queryByText('Saved')).toBeNull()
    expect(screen.queryByText('Unsaved changes')).toBeNull()
  })

  it('renders one category add menu button per category instead of the old add-node select', async () => {
    await renderEditor(makeProject())
    expect(screen.queryByLabelText('Node type to add')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add node' })).toBeNull()
    for (const name of ['Generator', 'Input', 'Filter', 'Blend', 'Ramp', 'Math', 'Channel', 'Material', 'Output']) {
      const button = screen.getByRole('button', { name })
      expect(button.getAttribute('aria-expanded')).toBe('false')
      expect(button.getAttribute('aria-controls')).toBeTruthy()
    }
  })

  it('opens the Input category menu with only its node labels', async () => {
    await renderEditor(makeProject())
    fireEvent.click(screen.getByRole('button', { name: 'Input' }))
    const menu = screen.getByRole('group', { name: 'Input' })
    expect(within(menu).getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Image Input',
      'Material Input',
    ])
    expect(screen.queryByRole('button', { name: 'Noise' })).toBeNull()
  })

  it('opens the Material category menu and adds a material node from the keyboard', async () => {
    const user = userEvent.setup()
    const { session } = await renderEditor(makeProject())
    const trigger = screen.getByRole('button', { name: 'Material' })
    trigger.focus()
    await user.keyboard('{Enter}')
    const menu = screen.getByRole('group', { name: 'Material' })
    expect(within(menu).getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Compose Material',
      'Decompose Material',
    ])
    await user.tab()
    const compose = screen.getByRole('button', { name: 'Compose Material' })
    expect(document.activeElement).toBe(compose)
    await user.keyboard('{Enter}')
    expect(screen.queryByRole('group', { name: 'Material' })).toBeNull()
    const project = projectFromSession(session)
    expect(project.schemaVersion).toBe(1)
    expect(project.nodes.some((node) => node.type === 'compose-material')).toBe(true)
    expect(session.getState().dirty).toBe(true)
  })

  it('switches between category menus so only one is open at a time', async () => {
    await renderEditor(makeProject())
    fireEvent.click(screen.getByRole('button', { name: 'Generator' }))
    expect(screen.getByRole('group', { name: 'Generator' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Noise' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Input' }))
    expect(screen.queryByRole('group', { name: 'Generator' })).toBeNull()
    expect(screen.getByRole('group', { name: 'Input' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Noise' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Generator' }).getAttribute('aria-expanded')).toBe(
      'false',
    )
    expect(screen.getByRole('button', { name: 'Input' }).getAttribute('aria-expanded')).toBe('true')
  })

  it('toggles an open category closed without adding a node', async () => {
    const { session } = await renderEditor(makeProject())
    const before = session.getState()
    const trigger = screen.getByRole('button', { name: 'Generator' })
    fireEvent.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('group', { name: 'Generator' })).toBeNull()
    expect(session.getState().content).toBe(before.content)
    expect(session.getState().dirty).toBe(false)
  })

  it('closes the category menu after selecting a node', async () => {
    const { session } = await renderEditor(makeProject())
    fireEvent.click(screen.getByRole('button', { name: 'Input' }))
    expect(screen.getByRole('group', { name: 'Input' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Image Input' }))
    expect(screen.queryByRole('group', { name: 'Input' })).toBeNull()
    expect(projectFromSession(session).nodes.some((node) => node.type === 'image')).toBe(true)
  })

  it('closes the open menu on Escape and returns focus to its category button', async () => {
    await renderEditor(makeProject())
    const trigger = screen.getByRole('button', { name: 'Generator' })
    trigger.focus()
    fireEvent.click(trigger)
    expect(screen.getByRole('group', { name: 'Generator' })).toBeTruthy()
    screen.getByRole('button', { name: 'Noise' }).focus()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('group', { name: 'Generator' })).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('closes the open menu when mousedown happens outside it', async () => {
    await renderEditor(makeProject())
    fireEvent.click(screen.getByRole('button', { name: 'Generator' }))
    expect(screen.getByRole('group', { name: 'Generator' })).toBeTruthy()
    fireEvent.mouseDown(document.body)
    expect(screen.queryByRole('group', { name: 'Generator' })).toBeNull()
  })

  it('keeps the menu open for mousedown inside it', async () => {
    await renderEditor(makeProject())
    fireEvent.click(screen.getByRole('button', { name: 'Generator' }))
    const noise = screen.getByRole('button', { name: 'Noise' })
    fireEvent.mouseDown(noise)
    expect(screen.getByRole('group', { name: 'Generator' })).toBeTruthy()
  })

  it('removes document dismissal listeners when the menu closes or unmounts', async () => {
    const { unmount } = await renderEditor(makeProject())
    const addSpy = vi.spyOn(document, 'addEventListener')
    const removeSpy = vi.spyOn(document, 'removeEventListener')
    const trigger = screen.getByRole('button', { name: 'Generator' })

    try {
      fireEvent.click(trigger)
      expect(addSpy.mock.calls.filter(([type]) => type === 'keydown')).toHaveLength(1)
      expect(addSpy.mock.calls.filter(([type]) => type === 'mousedown')).toHaveLength(1)

      fireEvent.click(trigger)
      expect(removeSpy.mock.calls.filter(([type]) => type === 'keydown')).toHaveLength(1)
      expect(removeSpy.mock.calls.filter(([type]) => type === 'mousedown')).toHaveLength(1)

      fireEvent.click(trigger)
      unmount()
      expect(removeSpy.mock.calls.filter(([type]) => type === 'keydown')).toHaveLength(2)
      expect(removeSpy.mock.calls.filter(([type]) => type === 'mousedown')).toHaveLength(2)
    } finally {
      addSpy.mockRestore()
      removeSpy.mockRestore()
    }
  })

  it('operates a category menu and selects a node with Enter', async () => {
    const user = userEvent.setup()
    const { session } = await renderEditor(makeProject())
    const generator = screen.getByRole('button', { name: 'Generator' })
    generator.focus()
    await user.keyboard('{Enter}')
    expect(generator.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('group', { name: 'Generator' })).toBeTruthy()

    await user.tab()
    const noise = screen.getByRole('button', { name: 'Noise' })
    expect(document.activeElement).toBe(noise)
    await user.keyboard('{Enter}')

    expect(screen.queryByRole('group', { name: 'Generator' })).toBeNull()
    expect(projectFromSession(session).nodes.some((node) => node.type === 'noise')).toBe(true)
  })

  it('operates a category menu and selects a node with Space', async () => {
    const user = userEvent.setup()
    const { session } = await renderEditor(makeProject())
    const input = screen.getByRole('button', { name: 'Input' })
    input.focus()
    await user.keyboard(' ')
    expect(input.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('group', { name: 'Input' })).toBeTruthy()

    await user.tab()
    await user.tab()
    const material = screen.getByRole('button', { name: 'Material Input' })
    expect(document.activeElement).toBe(material)
    await user.keyboard(' ')

    expect(screen.queryByRole('group', { name: 'Input' })).toBeNull()
    expect(
      projectFromSession(session).nodes.some((node) => node.type === 'material' && node.id !== 'mat'),
    ).toBe(true)
  })

  it('exposes accessible names and expanded state for category menus', async () => {
    await renderEditor(makeProject())
    const input = screen.getByRole('button', { name: 'Input' })
    expect(input.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('group', { name: 'Input' })).toBeNull()

    fireEvent.click(input)
    expect(input.getAttribute('aria-expanded')).toBe('true')
    const group = screen.getByRole('group', { name: 'Input' })
    expect(input.getAttribute('aria-controls')).toBe(group.id)
    expect(within(group).getByRole('button', { name: 'Image Input' })).toBeTruthy()
    expect(within(group).getByRole('button', { name: 'Material Input' })).toBeTruthy()
  })

  it('keeps the pending connection hint and cancel action alongside category buttons', async () => {
    const project = makeProject()
    project.connections = []
    const { session } = await renderEditor(project)
    const before = session.getState()

    fireEvent.click(portButton('mat output diffuse'))
    expect(screen.getByText(/Connecting from mat \(diffuse\)/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Cancel connection' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Generator' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Output' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel connection' }))
    expect(screen.queryByText(/Connecting from/)).toBeNull()
    expect(session.getState().content).toBe(before.content)
    expect(session.getState().dirty).toBe(false)
    expect(projectFromSession(session).connections).toEqual([])
  })

  it('connects a valid output to a Material Output input through the graph editor', async () => {
    const project = makeProject()
    project.connections = []
    const { session } = await renderEditor(project)

    fireEvent.click(screen.getByRole('button', { name: 'mat output diffuse' }))
    expect(screen.getByText(/Connecting from mat \(diffuse\)/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'out input baseColor' }))

    expect(projectFromSession(session).connections).toHaveLength(1)
    expect(session.getState().dirty).toBe(true)
  })

  it('shows a default Material Output node for a blank project', async () => {
    const { session } = await renderEditor('')
    expect(screen.getByText('Material Output')).toBeTruthy()
    const project = projectFromSession(session)
    expect(project.nodes).toHaveLength(1)
    expect(project.nodes[0].type).toBe('material-output')
    expect(session.getState().dirty).toBe(false)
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
    const loaded = projectFromSession(session)
    expect(loaded).toEqual(legacy)
    expect(session.getState().dirty).toBe(false)
    expect(screen.getByText('Unknown: map-output')).toBeTruthy()
    const issues = validateProject(loaded)
    expect(
      issues.some(
        (issue) =>
          issue.severity === 'error' &&
          issue.message.includes('has unknown type "map-output"'),
      ),
    ).toBe(true)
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

  it('drags and deletes nodes in the graph editor', async () => {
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
    expect(input).toHaveProperty('disabled', false)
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

  it('synchronizes live state and applies panel export-settings commands as dirty edits', async () => {
    const listeners = new Map<LocalEventTopic, Set<(event: LocalEvent) => void>>()
    const published: Array<{ topic: LocalEventTopic; payload: unknown }> = []
    const editor: EditorPanelClient = {
      instanceId: 'editor-1',
      capabilities: { localEvents: true, editorContext: true },
      publishLocal: vi.fn(async (topic, payload) => {
        published.push({ topic, payload })
        return { topic, seq: published.length }
      }),
      subscribeLocal: vi.fn(async (topic) => ({ topic, seq: 1 })),
      onLocalEvent: (topic, listener) => {
        let set = listeners.get(topic)
        if (!set) {
          set = new Set()
          listeners.set(topic, set)
        }
        set.add(listener as (event: LocalEvent) => void)
        return () => set?.delete(listener as (event: LocalEvent) => void)
      },
    }
    const emit = (topic: LocalEventTopic, payload: unknown) => {
      const event = { topic, seq: 1, payload, from: 'panel-1' } as LocalEvent
      for (const listener of [...(listeners.get(topic) ?? [])]) listener(event)
    }
    const { bridge, session } = await renderEditor(makeProject(), editor)
    await waitFor(() =>
      expect(
        published.some(
          (item) =>
            item.topic === MATERIAL_STATE_TOPIC &&
            (item.payload as { instanceId: string }).instanceId === 'editor-1',
        ),
      ).toBe(true),
    )
    const initialContent = session.getState().content

    act(() => emit(MATERIAL_STATE_REQUEST_TOPIC, { instanceId: 'editor-other' }))
    const afterMismatch = published.length
    expect(afterMismatch).toBeGreaterThan(0)

    act(() =>
      emit(MATERIAL_COMMAND_TOPIC, {
        instanceId: 'editor-other',
        command: 'update-export-settings',
        patch: { resolution: '4k' },
      }),
    )
    expect(session.getState().content).toBe(initialContent)

    act(() =>
      emit(MATERIAL_COMMAND_TOPIC, {
        instanceId: 'editor-1',
        command: 'update-export-settings',
        patch: { resolution: '4k', format: 'png' },
      }),
    )
    expect(session.getState().dirty).toBe(true)
    expect(projectFromSession(session).exportSettings).toMatchObject({
      resolution: '4k',
      format: 'png',
    })
    await waitFor(() =>
      expect(
        published.some(
          (item) =>
            item.topic === MATERIAL_STATE_TOPIC &&
            (item.payload as { content: string }).content.includes('"resolution": "4k"'),
        ),
      ).toBe(true),
    )

    const saveContent = await bridge.emitSaveRequest()
    expect('text' in saveContent && saveContent.text).toContain('"resolution": "4k"')
    act(() => bridge.emitSaveResult({ ok: true, version: 'v2' }))
    expect(session.getState().dirty).toBe(false)
  })
})

function portButton(name: string): HTMLButtonElement {
  return screen.getByRole('button', { name }) as HTMLButtonElement
}

function pendingWire(): SVGPathElement | null {
  return document.querySelector('.wire-pending')
}

function wireFor(connectionId: string): SVGPathElement {
  return document.querySelector(
    `.wire[data-connection-id="${connectionId}"]`,
  ) as SVGPathElement
}

function hitFor(connectionId: string): SVGPathElement {
  return document.querySelector(
    `.wire-hit[data-connection-id="${connectionId}"]`,
  ) as SVGPathElement
}

function makeTwoConnectionProject(): MaterialProject {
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
      {
        id: 'connection-2',
        from: { nodeId: 'mat', portId: 'roughness' },
        to: { nodeId: 'out', portId: 'roughness' },
      },
    ],
    exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
  }
}

describe('MaterialEditorApp drag-to-connect and wire editing', () => {
  it('creates a connection by dragging from an output to an input', async () => {
    const project = makeProject()
    project.connections = []
    const { session } = await renderEditor(project)
    const outPort = portButton('mat output diffuse')
    const inPort = portButton('out input baseColor')

    fireEvent.mouseDown(outPort, { button: 0, clientX: 100, clientY: 100 })
    fireEvent.mouseMove(inPort, { clientX: 300, clientY: 120 })
    expect(pendingWire()).not.toBeNull()
    expect(inPort.dataset.dropState).toBe('valid')
    expect(inPort.className).toContain('drop-valid')
    fireEvent.mouseUp(inPort, { clientX: 300, clientY: 120 })

    expect(pendingWire()).toBeNull()
    expect(projectFromSession(session).connections).toHaveLength(1)
    expect(projectFromSession(session).connections[0]).toMatchObject({
      from: { nodeId: 'mat', portId: 'diffuse' },
      to: { nodeId: 'out', portId: 'baseColor' },
    })
    expect(session.getState().dirty).toBe(true)
  })

  it('creates a connection by dragging from an input to an output', async () => {
    const project = makeProject()
    project.connections = []
    const { session } = await renderEditor(project)
    const inPort = portButton('out input baseColor')
    const outPort = portButton('mat output diffuse')

    fireEvent.mouseDown(inPort, { button: 0, clientX: 300, clientY: 120 })
    fireEvent.mouseMove(outPort, { clientX: 100, clientY: 100 })
    fireEvent.mouseUp(outPort, { clientX: 100, clientY: 100 })

    expect(pendingWire()).toBeNull()
    expect(projectFromSession(session).connections).toHaveLength(1)
    expect(projectFromSession(session).connections[0]).toMatchObject({
      from: { nodeId: 'mat', portId: 'diffuse' },
      to: { nodeId: 'out', portId: 'baseColor' },
    })
    expect(session.getState().dirty).toBe(true)
  })

  it('moves the pending wire in canvas coordinates including scroll and snaps to ports', async () => {
    const project = makeProject()
    project.connections = []
    await renderEditor(project)
    const canvas = document.querySelector('.graph-canvas') as HTMLElement
    Object.defineProperty(canvas, 'scrollLeft', { value: 30, configurable: true })
    Object.defineProperty(canvas, 'scrollTop', { value: 15, configurable: true })
    const rectSpy = vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
      left: 10,
      top: 20,
      right: 500,
      bottom: 400,
      width: 490,
      height: 380,
      x: 10,
      y: 20,
      toJSON: () => ({}),
    })
    const outPort = portButton('mat output diffuse')
    const inPort = portButton('out input baseColor')

    fireEvent.mouseDown(outPort, { button: 0, clientX: 100, clientY: 100 })
    fireEvent.mouseMove(window, { clientX: 130, clientY: 90 })
    expect(pendingWire()?.getAttribute('d')).toBe('M 240 302 C 285 302, 105 85, 150 85')

    fireEvent.mouseMove(inPort, { clientX: 300, clientY: 120 })
    expect(pendingWire()?.getAttribute('d')).toBe('M 240 302 C 280 302, 260 72, 300 72')
    expect(inPort.className).toContain('drop-valid')
    fireEvent.mouseUp(window, { clientX: 300, clientY: 120 })
    rectSpy.mockRestore()
  })

  it('cancels a pending wire on Escape without changing the project', async () => {
    const project = makeProject()
    project.connections = []
    const { session } = await renderEditor(project)
    const outPort = portButton('mat output diffuse')

    fireEvent.mouseDown(outPort, { button: 0, clientX: 100, clientY: 100 })
    fireEvent.mouseMove(window, { clientX: 200, clientY: 150 })
    expect(pendingWire()).not.toBeNull()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(pendingWire()).toBeNull()
    fireEvent.mouseUp(window, { clientX: 200, clientY: 150 })
    expect(projectFromSession(session).connections).toEqual([])
    expect(session.getState().dirty).toBe(false)
  })

  it('cancels a pending wire on window blur without changing the project', async () => {
    const project = makeProject()
    project.connections = []
    const { session } = await renderEditor(project)
    const outPort = portButton('mat output diffuse')

    fireEvent.mouseDown(outPort, { button: 0, clientX: 100, clientY: 100 })
    fireEvent.mouseMove(window, { clientX: 200, clientY: 150 })
    expect(pendingWire()).not.toBeNull()
    fireEvent.blur(window)
    expect(pendingWire()).toBeNull()
    expect(session.getState().dirty).toBe(false)
    expect(projectFromSession(session).connections).toEqual([])
  })

  it('cancels a pending wire when released on empty canvas', async () => {
    const project = makeProject()
    project.connections = []
    const { session } = await renderEditor(project)
    const outPort = portButton('mat output diffuse')
    const canvas = document.querySelector('.graph-canvas') as HTMLElement

    fireEvent.mouseDown(outPort, { button: 0, clientX: 100, clientY: 100 })
    fireEvent.mouseMove(canvas, { clientX: 200, clientY: 150 })
    expect(pendingWire()).not.toBeNull()
    fireEvent.mouseUp(canvas, { clientX: 200, clientY: 150 })
    expect(pendingWire()).toBeNull()
    expect(projectFromSession(session).connections).toEqual([])
    expect(session.getState().dirty).toBe(false)
  })

  it('shows a forbidden state for port-kind mismatch and reports the validation error', async () => {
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
    const source = portButton('noise output out')
    const target = portButton('blur input in')

    fireEvent.mouseDown(source, { button: 0, clientX: 100, clientY: 100 })
    fireEvent.mouseMove(target, { clientX: 300, clientY: 120 })
    expect(target.dataset.dropState).toBe('forbidden')
    expect(target.className).toContain('drop-forbidden')
    expect(target.querySelector('.port-blocked')?.textContent).toBe('⊘')
    expect(pendingWire()?.getAttribute('class')).toContain('forbidden')
    expect(document.querySelector('.wire-blocked-icon')?.textContent).toBe('⊘')
    fireEvent.mouseUp(target, { clientX: 300, clientY: 120 })

    expect(screen.getByRole('alert').textContent).toMatch(/Cannot connect gray output/)
    expect(session.getState().content).toBe(before)
    expect(pendingWire()).toBeNull()
  })

  it('shows a forbidden state for Material Output map-kind mismatch', async () => {
    const project = makeProject()
    project.connections = []
    const { session } = await renderEditor(project)
    const before = session.getState().content
    const source = portButton('mat output roughness')
    const target = portButton('out input baseColor')

    fireEvent.mouseDown(source, { button: 0, clientX: 100, clientY: 100 })
    fireEvent.mouseMove(target, { clientX: 300, clientY: 120 })
    expect(target.dataset.dropState).toBe('forbidden')
    fireEvent.mouseUp(target, { clientX: 300, clientY: 120 })

    expect(screen.getByRole('alert').textContent).toMatch(/Cannot connect gray output/)
    expect(session.getState().content).toBe(before)
  })

  it('shows a forbidden state for duplicate connections', async () => {
    const { session } = await renderEditor(makeProject())
    const before = session.getState().content
    const source = portButton('mat output diffuse')
    const target = portButton('out input baseColor')

    fireEvent.mouseDown(source, { button: 0, clientX: 100, clientY: 100 })
    fireEvent.mouseMove(target, { clientX: 300, clientY: 120 })
    expect(target.dataset.dropState).toBe('forbidden')
    fireEvent.mouseUp(target, { clientX: 300, clientY: 120 })

    expect(screen.getByRole('alert').textContent).toMatch(/already exists/)
    expect(session.getState().content).toBe(before)
    expect(projectFromSession(session).connections).toHaveLength(1)
  })

  it('shows a forbidden state for cyclic connections', async () => {
    const project: MaterialProject = {
      schemaVersion: 1,
      nodes: [
        { id: 'blur1', type: 'blur', x: 0, y: 0, params: { radius: 4 } },
        { id: 'blur2', type: 'blur', x: 250, y: 0, params: { radius: 4 } },
      ],
      connections: [
        {
          id: 'connection-1',
          from: { nodeId: 'blur1', portId: 'out' },
          to: { nodeId: 'blur2', portId: 'in' },
        },
      ],
      exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
    }
    const { session } = await renderEditor(project)
    const before = session.getState().content
    const source = portButton('blur2 output out')
    const target = portButton('blur1 input in')

    fireEvent.mouseDown(source, { button: 0, clientX: 100, clientY: 100 })
    fireEvent.mouseMove(target, { clientX: 300, clientY: 120 })
    expect(target.dataset.dropState).toBe('forbidden')
    fireEvent.mouseUp(target, { clientX: 300, clientY: 120 })

    expect(screen.getByRole('alert').textContent).toMatch(/cycle/)
    expect(session.getState().content).toBe(before)
  })

  it('shows a forbidden state for same-direction ports', async () => {
    const project = makeProject()
    project.connections = []
    project.nodes.push({ id: 'blur', type: 'blur', x: 300, y: 250, params: { radius: 4 } })
    const { session } = await renderEditor(project)
    const before = session.getState().content

    const outputSource = portButton('mat output diffuse')
    const outputTarget = portButton('mat output normal')
    fireEvent.mouseDown(outputSource, { button: 0, clientX: 100, clientY: 100 })
    fireEvent.mouseMove(outputTarget, { clientX: 200, clientY: 140 })
    expect(outputTarget.dataset.dropState).toBe('forbidden')
    fireEvent.mouseUp(outputTarget, { clientX: 200, clientY: 140 })
    expect(screen.getByRole('alert').textContent).toMatch(/two output ports/)
    expect(session.getState().content).toBe(before)

    const inputSource = portButton('out input baseColor')
    const inputTarget = portButton('blur input in')
    fireEvent.mouseDown(inputSource, { button: 0, clientX: 300, clientY: 120 })
    fireEvent.mouseMove(inputTarget, { clientX: 400, clientY: 300 })
    expect(inputTarget.dataset.dropState).toBe('forbidden')
    fireEvent.mouseUp(inputTarget, { clientX: 400, clientY: 300 })
    expect(screen.getByRole('alert').textContent).toMatch(/two input ports/)
    expect(session.getState().content).toBe(before)
  })

  it('keeps click-to-connect working for sub-threshold pointer movement', async () => {
    const project = makeProject()
    project.connections = []
    const { session } = await renderEditor(project)
    const outPort = portButton('mat output diffuse')
    const inPort = portButton('out input baseColor')

    fireEvent.mouseDown(outPort, { button: 0, clientX: 100, clientY: 100 })
    fireEvent.mouseMove(window, { clientX: 102, clientY: 101 })
    fireEvent.mouseUp(window, { clientX: 102, clientY: 101 })
    expect(pendingWire()).toBeNull()
    fireEvent.click(outPort)
    expect(screen.getByText(/Connecting from mat \(diffuse\)/)).toBeTruthy()
    fireEvent.click(inPort)
    expect(projectFromSession(session).connections).toHaveLength(1)
  })

  it('suppresses the follow-up click after a drag and clears pending state and messages', async () => {
    const project = makeProject()
    project.connections = []
    const { session } = await renderEditor(project)
    const outPort = portButton('mat output diffuse')
    const inPort = portButton('out input baseColor')

    fireEvent.click(portButton('mat output normal'))
    fireEvent.click(inPort)
    expect(screen.getByRole('alert').textContent).toMatch(/Cannot connect normal output/)
    fireEvent.click(outPort)
    expect(screen.getByText(/Connecting from mat \(diffuse\)/)).toBeTruthy()

    fireEvent.mouseDown(outPort, { button: 0, clientX: 100, clientY: 100 })
    fireEvent.mouseMove(inPort, { clientX: 300, clientY: 120 })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByText(/Connecting from/)).toBeNull()
    fireEvent.mouseUp(inPort, { clientX: 300, clientY: 120 })

    fireEvent.click(outPort)
    expect(screen.queryByText(/Connecting from/)).toBeNull()
    expect(projectFromSession(session).connections).toHaveLength(1)

    fireEvent.click(portButton('mat output normal'))
    expect(screen.getByText(/Connecting from mat \(normal\)/)).toBeTruthy()
  })

  it('selects and highlights a wire without selecting a node', async () => {
    await renderEditor(makeProject())
    expect(wireFor('connection-1').classList.contains('selected')).toBe(false)

    fireEvent.click(hitFor('connection-1'))
    expect(wireFor('connection-1').classList.contains('selected')).toBe(true)
    expect(wireFor('connection-1').getAttribute('data-selected')).toBe('true')
    expect(document.querySelector('.node-card.selected')).toBeNull()
  })

  it('switches wire selection when another wire is clicked', async () => {
    await renderEditor(makeTwoConnectionProject())
    fireEvent.click(hitFor('connection-1'))
    expect(wireFor('connection-1').classList.contains('selected')).toBe(true)
    fireEvent.click(hitFor('connection-2'))
    expect(wireFor('connection-1').classList.contains('selected')).toBe(false)
    expect(wireFor('connection-2').classList.contains('selected')).toBe(true)
    expect(document.querySelectorAll('.wire.selected')).toHaveLength(1)
  })

  it('clears wire selection when the canvas background is clicked', async () => {
    await renderEditor(makeProject())
    const canvas = document.querySelector('.graph-canvas') as HTMLElement

    fireEvent.click(hitFor('connection-1'))
    expect(wireFor('connection-1').classList.contains('selected')).toBe(true)
    fireEvent.mouseDown(canvas)
    expect(document.querySelector('.wire.selected')).toBeNull()

    fireEvent.click(hitFor('connection-1'))
    expect(wireFor('connection-1').classList.contains('selected')).toBe(true)
    fireEvent.click(canvas)
    expect(document.querySelector('.wire.selected')).toBeNull()
  })

  it('clears stale wire selection after toolbar removal', async () => {
    const { session } = await renderEditor(makeProject())
    fireEvent.click(hitFor('connection-1'))
    expect(screen.getByRole('button', { name: 'Remove selected connection' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Remove selected connection' }))
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Remove selected connection' })).toBeNull()
    })
    expect(document.querySelector('.wire.selected')).toBeNull()
    expect(projectFromSession(session).connections).toEqual([])
  })

  it('clears stale wire selection after node deletion', async () => {
    const { session } = await renderEditor(makeProject())
    fireEvent.click(hitFor('connection-1'))
    expect(screen.getByRole('button', { name: 'Remove selected connection' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Delete out' }))
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Remove selected connection' })).toBeNull()
    })
    expect(document.querySelector('.wire.selected')).toBeNull()
    expect(projectFromSession(session).connections).toEqual([])
  })

  it('clears stale wire selection after an external project reload', async () => {
    const { bridge } = await renderEditor(makeProject())
    fireEvent.click(hitFor('connection-1'))
    expect(screen.getByRole('button', { name: 'Remove selected connection' })).toBeTruthy()

    const reloaded = makeProject()
    reloaded.connections = []
    bridge.text = serializeProject(reloaded)
    bridge.version = 'v2'
    await act(async () => {
      bridge.emitFileChanged({ path: '/materials/rock.material.json', kind: 'changed', version: 'v2' })
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Remove selected connection' })).toBeNull()
    })
    expect(document.querySelector('.wire.selected')).toBeNull()
  })

  it('deletes the selected connection with Delete and clears selection', async () => {
    const { session } = await renderEditor(makeProject())
    fireEvent.click(hitFor('connection-1'))

    fireEvent.keyDown(window, { key: 'Delete' })
    expect(projectFromSession(session).connections).toEqual([])
    expect(session.getState().dirty).toBe(true)
    expect(screen.queryByRole('button', { name: 'Remove selected connection' })).toBeNull()
    expect(document.querySelector('.wire.selected')).toBeNull()
  })

  it('deletes the selected connection with Backspace and clears selection', async () => {
    const { session } = await renderEditor(makeProject())
    fireEvent.click(hitFor('connection-1'))

    fireEvent.keyDown(window, { key: 'Backspace' })
    expect(projectFromSession(session).connections).toEqual([])
    expect(session.getState().dirty).toBe(true)
    expect(screen.queryByRole('button', { name: 'Remove selected connection' })).toBeNull()
    expect(document.querySelector('.wire.selected')).toBeNull()
  })

  it('removes the selected connection from the toolbar', async () => {
    const { session } = await renderEditor(makeProject())
    fireEvent.click(hitFor('connection-1'))
    expect(screen.getByRole('button', { name: 'Remove selected connection' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Remove selected connection' }))
    expect(projectFromSession(session).connections).toEqual([])
    expect(session.getState().dirty).toBe(true)
    expect(screen.queryByRole('button', { name: 'Remove selected connection' })).toBeNull()
  })

  it('ignores Delete and Backspace while editing node parameters', async () => {
    const project = makeProject()
    project.nodes.push({
      id: 'math',
      type: 'math',
      x: 300,
      y: 250,
      params: { operation: 'multiply' },
    })
    const { session } = await renderEditor(project)
    fireEvent.click(hitFor('connection-1'))
    const before = session.getState().content

    const folderInput = screen.getByLabelText('Material folder')
    fireEvent.keyDown(folderInput, { key: 'Backspace' })
    fireEvent.keyDown(folderInput, { key: 'Delete' })
    const mathCard = document.querySelector('[data-node-id="math"]') as HTMLElement
    const operationSelect = within(mathCard).getByLabelText('Operation')
    fireEvent.keyDown(operationSelect, { key: 'Delete' })

    const editable = document.createElement('div')
    editable.setAttribute('contenteditable', 'true')
    document.body.appendChild(editable)
    fireEvent.keyDown(editable, { key: 'Delete' })
    fireEvent.keyDown(editable, { key: 'Backspace' })
    editable.remove()

    expect(projectFromSession(session).connections).toHaveLength(1)
    expect(session.getState().content).toBe(before)
    expect(session.getState().dirty).toBe(false)
    expect(screen.getByRole('button', { name: 'Remove selected connection' })).toBeTruthy()
  })

  it('does nothing on Delete or Backspace when no wire is selected', async () => {
    const { session } = await renderEditor(makeProject())
    const before = session.getState().content

    fireEvent.keyDown(window, { key: 'Delete' })
    fireEvent.keyDown(window, { key: 'Backspace' })

    expect(session.getState().content).toBe(before)
    expect(session.getState().dirty).toBe(false)
    expect(projectFromSession(session).connections).toHaveLength(1)
  })

  it('replaces an occupied input connection through click-to-connect and marks the project dirty', async () => {
    const project = makeProject()
    project.nodes.push({
      id: 'mat2',
      type: 'material',
      x: 10,
      y: 220,
      params: { folder: '/rocks2' },
    })
    const { session } = await renderEditor(project)

    fireEvent.click(portButton('mat2 output diffuse'))
    fireEvent.click(portButton('out input baseColor'))

    const connections = projectFromSession(session).connections
    expect(connections).toHaveLength(1)
    expect(connections[0]).toMatchObject({
      from: { nodeId: 'mat2', portId: 'diffuse' },
      to: { nodeId: 'out', portId: 'baseColor' },
    })
    expect(session.getState().dirty).toBe(true)
  })

  it('replaces an occupied input connection by dragging output-to-input and keeps occupied inputs valid', async () => {
    const project = makeTwoConnectionProject()
    project.nodes.push({
      id: 'mat2',
      type: 'material',
      x: 10,
      y: 220,
      params: { folder: '/rocks2' },
    })
    const { session } = await renderEditor(project)
    const source = portButton('mat2 output diffuse')
    const target = portButton('out input baseColor')

    fireEvent.mouseDown(source, { button: 0, clientX: 100, clientY: 100 })
    fireEvent.mouseMove(target, { clientX: 300, clientY: 120 })
    expect(target.dataset.dropState).toBe('valid')
    expect(target.className).toContain('drop-valid')
    fireEvent.mouseUp(target, { clientX: 300, clientY: 120 })

    const connections = projectFromSession(session).connections
    expect(connections).toHaveLength(2)
    const baseColor = connections.filter(
      (connection) =>
        connection.to.nodeId === 'out' && connection.to.portId === 'baseColor',
    )
    expect(baseColor).toHaveLength(1)
    expect(baseColor[0]).toMatchObject({
      from: { nodeId: 'mat2', portId: 'diffuse' },
      to: { nodeId: 'out', portId: 'baseColor' },
    })
    expect(
      connections.some(
        (connection) =>
          connection.from.nodeId === 'mat' &&
          connection.from.portId === 'roughness' &&
          connection.to.portId === 'roughness',
      ),
    ).toBe(true)
    expect(session.getState().dirty).toBe(true)
  })

  it('replaces an occupied input connection by dragging input-to-output and marks the project dirty', async () => {
    const project = makeTwoConnectionProject()
    project.nodes.push({
      id: 'mat2',
      type: 'material',
      x: 10,
      y: 220,
      params: { folder: '/rocks2' },
    })
    const { session } = await renderEditor(project)
    const input = portButton('out input baseColor')
    const output = portButton('mat2 output diffuse')

    fireEvent.mouseDown(input, { button: 0, clientX: 300, clientY: 120 })
    fireEvent.mouseMove(output, { clientX: 100, clientY: 100 })
    expect(output.dataset.dropState).toBe('valid')
    fireEvent.mouseUp(output, { clientX: 100, clientY: 100 })

    const connections = projectFromSession(session).connections
    expect(connections).toHaveLength(2)
    const baseColor = connections.filter(
      (connection) =>
        connection.to.nodeId === 'out' && connection.to.portId === 'baseColor',
    )
    expect(baseColor).toHaveLength(1)
    expect(baseColor[0]).toMatchObject({
      from: { nodeId: 'mat2', portId: 'diffuse' },
      to: { nodeId: 'out', portId: 'baseColor' },
    })
    expect(session.getState().dirty).toBe(true)
  })

  it('rejects invalid replacement attempts without changing content or dirty state', async () => {
    const { session } = await renderEditor(makeProject())
    const before = session.getState().content

    const target = portButton('out input baseColor')

    fireEvent.click(portButton('mat output diffuse'))
    fireEvent.click(target)
    expect(screen.getByRole('alert').textContent).toMatch(/already exists/)
    expect(session.getState().content).toBe(before)
    expect(session.getState().dirty).toBe(false)
    expect(projectFromSession(session).connections).toHaveLength(1)

    const source = portButton('mat output roughness')
    fireEvent.mouseDown(source, { button: 0, clientX: 100, clientY: 100 })
    fireEvent.mouseMove(target, { clientX: 300, clientY: 120 })
    expect(target.dataset.dropState).toBe('forbidden')
    fireEvent.mouseUp(target, { clientX: 300, clientY: 120 })
    expect(screen.getByRole('alert').textContent).toMatch(/Cannot connect gray output/)
    expect(session.getState().content).toBe(before)
    expect(session.getState().dirty).toBe(false)
    expect(projectFromSession(session).connections).toHaveLength(1)
  })
})

describe('MaterialEditorApp canvas viewport', () => {
  it('renders node cards and wires inside the transformed graph world while the toolbar stays outside', async () => {
    await renderEditor(makeProject())
    const canvas = document.querySelector('.graph-canvas') as HTMLElement
    const world = document.querySelector('.graph-world') as HTMLElement
    const toolbar = document.querySelector('.graph-toolbar') as HTMLElement

    expect(world.parentElement).toBe(canvas)
    expect(world.querySelector('svg.graph-wires')).toBeTruthy()
    expect(world.querySelectorAll('.node-card')).toHaveLength(2)
    expect(world.querySelector('[data-node-id="mat"]')).toBeTruthy()
    expect(toolbar.contains(world)).toBe(false)
    expect(canvas.contains(toolbar)).toBe(false)
    expect(toolbar.contains(screen.getByRole('button', { name: 'Pan tool' }))).toBe(true)
    expect(readViewport()).toEqual({ x: 0, y: 0, zoom: 1 })
  })

  it('keeps viewport transforms ephemeral and leaves session content and dirty state unchanged', async () => {
    const { session } = await renderEditor(makeProject())
    const before = session.getState()
    const canvas = document.querySelector('.graph-canvas') as HTMLElement

    fireEvent.click(screen.getByRole('button', { name: 'Pan tool' }))
    dragMouse(canvas, { x: 10, y: 20 }, { x: 60, y: 50 })
    expect(readViewport()).toEqual({ x: 50, y: 30, zoom: 1 })
    expect(session.getState().content).toBe(before.content)
    expect(session.getState().dirty).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(readViewport().zoom).toBeCloseTo(1.25)
    expect(session.getState().content).toBe(before.content)
    expect(session.getState().dirty).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Reset view' }))
    expect(readViewport()).toEqual({ x: 0, y: 0, zoom: 1 })
    expect(session.getState().content).toBe(before.content)
    expect(session.getState().dirty).toBe(false)
  })

  it('provides accessible canvas toolbar controls with pressed, disabled, and reset behavior', async () => {
    await renderEditor(makeProject())
    const panTool = screen.getByRole('button', { name: 'Pan tool' }) as HTMLButtonElement
    const zoomTool = screen.getByRole('button', { name: 'Zoom tool' }) as HTMLButtonElement
    const zoomIn = screen.getByRole('button', { name: 'Zoom in' }) as HTMLButtonElement
    const zoomOut = screen.getByRole('button', { name: 'Zoom out' }) as HTMLButtonElement
    const reset = screen.getByRole('button', { name: 'Reset view' }) as HTMLButtonElement

    for (const button of [panTool, zoomTool, zoomIn, zoomOut, reset]) {
      expect(button.type).toBe('button')
    }
    expect(panTool.getAttribute('aria-pressed')).toBe('false')
    expect(zoomTool.getAttribute('aria-pressed')).toBe('false')
    expect(zoomIn.disabled).toBe(false)
    expect(zoomOut.disabled).toBe(false)

    fireEvent.click(panTool)
    expect(panTool.getAttribute('aria-pressed')).toBe('true')
    expect(zoomTool.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(zoomTool)
    expect(panTool.getAttribute('aria-pressed')).toBe('false')
    expect(zoomTool.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(zoomTool)
    expect(zoomTool.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(panTool)
    expect(panTool.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(panTool)
    expect(panTool.getAttribute('aria-pressed')).toBe('false')

    for (let index = 0; index < 20 && !zoomIn.disabled; index += 1) {
      fireEvent.click(zoomIn)
    }
    expect(zoomIn.disabled).toBe(true)
    expect(zoomOut.disabled).toBe(false)
    expect(readViewport().zoom).toBe(4)

    fireEvent.click(reset)
    expect(readViewport()).toEqual({ x: 0, y: 0, zoom: 1 })
    expect(zoomIn.disabled).toBe(false)
    expect(zoomOut.disabled).toBe(false)

    for (let index = 0; index < 20 && !zoomOut.disabled; index += 1) {
      fireEvent.click(zoomOut)
    }
    expect(zoomOut.disabled).toBe(true)
    expect(zoomIn.disabled).toBe(false)
    expect(readViewport().zoom).toBe(0.25)
  })

  it('steps toolbar zoom around the viewport center', async () => {
    await renderEditor(makeProject())
    const canvas = document.querySelector('.graph-canvas') as HTMLElement
    mockCanvasRect(canvas, { left: 0, top: 0, width: 400, height: 400 })

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    const zoomed = readViewport()
    expect(zoomed.zoom).toBeCloseTo(1.25)
    expect(zoomed.x).toBeCloseTo(-50)
    expect(zoomed.y).toBeCloseTo(-50)

    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }))
    const reset = readViewport()
    expect(reset.zoom).toBeCloseTo(1)
    expect(reset.x).toBeCloseTo(0)
    expect(reset.y).toBeCloseTo(0)
  })

  it('zooms around the click point with the Zoom tool and zooms out with Shift', async () => {
    await renderEditor(makeProject())
    const canvas = document.querySelector('.graph-canvas') as HTMLElement
    mockCanvasRect(canvas, { left: 0, top: 0, width: 500, height: 400 })

    fireEvent.click(screen.getByRole('button', { name: 'Zoom tool' }))
    fireEvent.click(canvas, { clientX: 200, clientY: 100 })
    let view = readViewport()
    expect(view.zoom).toBeCloseTo(1.25)
    expect(view.x).toBeCloseTo(-50)
    expect(view.y).toBeCloseTo(-25)

    fireEvent.click(canvas, { clientX: 200, clientY: 100, shiftKey: true })
    view = readViewport()
    expect(view.zoom).toBeCloseTo(1)
    expect(view.x).toBeCloseTo(0)
    expect(view.y).toBeCloseTo(0)
  })

  it('does not zoom when clicking a form control with the Zoom tool active', async () => {
    await renderEditor(makeProject())
    fireEvent.click(screen.getByRole('button', { name: 'Zoom tool' }))
    fireEvent.click(screen.getByLabelText('Material folder'))
    expect(readViewport()).toEqual({ x: 0, y: 0, zoom: 1 })
  })

  it('pans with the Pan tool without changing the project or dirty state', async () => {
    const { session } = await renderEditor(makeProject())
    const before = session.getState()
    const canvas = document.querySelector('.graph-canvas') as HTMLElement

    fireEvent.click(screen.getByRole('button', { name: 'Pan tool' }))
    dragMouse(canvas, { x: 100, y: 100 }, { x: 150, y: 130 })
    expect(readViewport()).toEqual({ x: 50, y: 30, zoom: 1 })
    expect(session.getState().content).toBe(before.content)
    expect(session.getState().dirty).toBe(false)
  })

  it('pans with the middle mouse button over a node header for any tool', async () => {
    const { session } = await renderEditor(makeProject())
    const card = document.querySelector('[data-node-id="mat"]') as HTMLElement
    const header = within(card).getByTitle('Drag to move node')

    dragMouse(header, { x: 100, y: 100 }, { x: 140, y: 110 }, 1)
    expect(readViewport()).toEqual({ x: 40, y: 10, zoom: 1 })
    expect(projectFromSession(session).nodes[0]).toMatchObject({ x: 10, y: 20 })
    expect(document.querySelector('.node-card.selected')).toBeNull()
    expect(session.getState().dirty).toBe(false)
  })

  it('does not drag or select a node when panning over its header with the Pan tool', async () => {
    const { session } = await renderEditor(makeProject())
    fireEvent.click(screen.getByRole('button', { name: 'Pan tool' }))
    const card = document.querySelector('[data-node-id="mat"]') as HTMLElement
    const header = within(card).getByTitle('Drag to move node')

    dragMouse(header, { x: 100, y: 100 }, { x: 160, y: 140 })
    expect(readViewport()).toEqual({ x: 60, y: 40, zoom: 1 })
    expect(projectFromSession(session).nodes[0]).toMatchObject({ x: 10, y: 20 })
    expect(document.querySelector('.node-card.selected')).toBeNull()
    expect(session.getState().dirty).toBe(false)
  })

  it.each(['edit', 'pan', 'zoom'] as const)(
    'pans with the right mouse button from the canvas background for the %s tool',
    async (tool) => {
      cleanup()
      const { session } = await renderEditor(makeProject())
      const before = session.getState()
      if (tool === 'pan') {
        fireEvent.click(screen.getByRole('button', { name: 'Pan tool' }))
      } else if (tool === 'zoom') {
        fireEvent.click(screen.getByRole('button', { name: 'Zoom tool' }))
      }
      const canvas = document.querySelector('.graph-canvas') as HTMLElement

      dragMouse(canvas, { x: 100, y: 100 }, { x: 150, y: 125 }, 2)

      expect(readViewport()).toEqual({ x: 50, y: 25, zoom: 1 })
      expect(session.getState().content).toBe(before.content)
      expect(session.getState().dirty).toBe(false)
    },
  )

  it('pans with a right-button drag over a node header without selecting or moving it', async () => {
    const { session } = await renderEditor(makeProject())
    const before = session.getState()
    const card = document.querySelector('[data-node-id="mat"]') as HTMLElement
    const header = within(card).getByTitle('Drag to move node')

    dragMouse(header, { x: 100, y: 100 }, { x: 140, y: 110 }, 2)

    expect(readViewport()).toEqual({ x: 40, y: 10, zoom: 1 })
    expect(projectFromSession(session).nodes[0]).toMatchObject({ x: 10, y: 20 })
    expect(document.querySelector('.node-card.selected')).toBeNull()
    expect(session.getState().content).toBe(before.content)
    expect(session.getState().dirty).toBe(false)
  })

  it('pans with a right-button drag over a port without starting a connection or selecting', async () => {
    const { session } = await renderEditor(makeProject())
    const before = session.getState()
    const port = portButton('mat output diffuse')

    dragMouse(port, { x: 100, y: 100 }, { x: 150, y: 120 }, 2)

    expect(readViewport()).toEqual({ x: 50, y: 20, zoom: 1 })
    expect(screen.queryByText(/Connecting from/)).toBeNull()
    expect(pendingWire()).toBeNull()
    expect(document.querySelector('.node-card.selected')).toBeNull()
    expect(session.getState().content).toBe(before.content)
    expect(session.getState().dirty).toBe(false)
  })

  it('pans with a right-button drag over a wire without selecting or moving the node', async () => {
    const { session } = await renderEditor(makeProject())
    const before = session.getState()
    const wire = hitFor('connection-1')

    dragMouse(wire, { x: 100, y: 100 }, { x: 130, y: 145 }, 2)

    expect(readViewport()).toEqual({ x: 30, y: 45, zoom: 1 })
    expect(wireFor('connection-1').getAttribute('data-selected')).toBeNull()
    expect(document.querySelector('.node-card.selected')).toBeNull()
    expect(projectFromSession(session).nodes[0]).toMatchObject({ x: 10, y: 20 })
    expect(session.getState().content).toBe(before.content)
    expect(session.getState().dirty).toBe(false)
  })

  it('prevents the canvas context menu and treats a right-click without dragging as a no-op', async () => {
    const { session } = await renderEditor(makeProject())
    const before = session.getState()
    const canvas = document.querySelector('.graph-canvas') as HTMLElement
    const card = document.querySelector('[data-node-id="mat"]') as HTMLElement
    const header = within(card).getByTitle('Drag to move node')

    const contextMenu = new MouseEvent('contextmenu', { bubbles: true, cancelable: true })
    act(() => {
      canvas.dispatchEvent(contextMenu)
    })
    expect(contextMenu.defaultPrevented).toBe(true)

    fireEvent.mouseDown(header, { button: 2, clientX: 100, clientY: 100 })
    fireEvent.mouseUp(window, { button: 2, clientX: 100, clientY: 100 })

    expect(readViewport()).toEqual({ x: 0, y: 0, zoom: 1 })
    expect(document.querySelector('.node-card.selected')).toBeNull()
    expect(session.getState().content).toBe(before.content)
    expect(session.getState().dirty).toBe(false)
  })

  it('pans with Space and primary drag over a port without connecting or selecting', async () => {
    const { session } = await renderEditor(makeProject())
    const canvas = document.querySelector('.graph-canvas') as HTMLElement
    const before = session.getState()
    const port = portButton('mat output diffuse')

    canvas.focus()
    fireEvent.keyDown(window, { key: ' ' })
    fireEvent.mouseDown(port, { button: 0, clientX: 100, clientY: 100 })
    fireEvent.mouseMove(window, { clientX: 150, clientY: 120 })
    fireEvent.mouseUp(window, { clientX: 150, clientY: 120 })
    fireEvent.click(port)
    fireEvent.keyUp(window, { key: ' ' })

    expect(readViewport()).toEqual({ x: 50, y: 20, zoom: 1 })
    expect(screen.queryByText(/Connecting from/)).toBeNull()
    expect(document.querySelector('.wire-pending')).toBeNull()
    expect(document.querySelector('.node-card.selected')).toBeNull()
    expect(session.getState().content).toBe(before.content)
    expect(session.getState().dirty).toBe(false)
  })

  it('ignores Space for panning while a node input has focus', async () => {
    const { session } = await renderEditor(makeProject())
    const input = screen.getByLabelText('Material folder') as HTMLInputElement
    input.focus()
    fireEvent.keyDown(input, { key: ' ' })
    const card = document.querySelector('[data-node-id="mat"]') as HTMLElement
    const header = within(card).getByTitle('Drag to move node')

    dragMouse(header, { x: 100, y: 100 }, { x: 150, y: 130 })
    expect(readViewport()).toEqual({ x: 0, y: 0, zoom: 1 })
    expect(projectFromSession(session).nodes[0]).toMatchObject({ x: 60, y: 50 })
  })

  it('ignores Space for panning while a button has focus', async () => {
    const { session } = await renderEditor(makeProject())
    const panButton = screen.getByRole('button', { name: 'Pan tool' })
    panButton.focus()
    fireEvent.keyDown(panButton, { key: ' ' })
    const card = document.querySelector('[data-node-id="mat"]') as HTMLElement
    const header = within(card).getByTitle('Drag to move node')

    dragMouse(header, { x: 100, y: 100 }, { x: 130, y: 120 })
    expect(readViewport()).toEqual({ x: 0, y: 0, zoom: 1 })
    expect(projectFromSession(session).nodes[0]).toMatchObject({ x: 40, y: 40 })
  })

  it('clears held Space on window blur', async () => {
    const { session } = await renderEditor(makeProject())
    const canvas = document.querySelector('.graph-canvas') as HTMLElement
    canvas.focus()
    fireEvent.keyDown(window, { key: ' ' })
    fireEvent.blur(window)
    const card = document.querySelector('[data-node-id="mat"]') as HTMLElement
    const header = within(card).getByTitle('Drag to move node')

    dragMouse(header, { x: 100, y: 100 }, { x: 130, y: 120 })
    expect(readViewport()).toEqual({ x: 0, y: 0, zoom: 1 })
    expect(projectFromSession(session).nodes[0]).toMatchObject({ x: 40, y: 40 })
  })

  it('zooms toward the pointer on wheel and enforces zoom limits while preventing default', async () => {
    const { session } = await renderEditor(makeProject())
    const canvas = document.querySelector('.graph-canvas') as HTMLElement
    mockCanvasRect(canvas, { left: 100, top: 50, width: 400, height: 300 })
    const before = session.getState()

    const dispatchWheel = (deltaY: number, deltaMode = 0) => {
      const event = new WheelEvent('wheel', {
        deltaY,
        deltaMode,
        clientX: 300,
        clientY: 200,
        bubbles: true,
        cancelable: true,
      })
      act(() => {
        canvas.dispatchEvent(event)
      })
      return event
    }

    expect(dispatchWheel(-120).defaultPrevented).toBe(true)
    let view = readViewport()
    expect(view.zoom).toBeGreaterThan(1)
    expect(view.zoom).toBeLessThanOrEqual(4)
    expect((200 - view.x) / view.zoom).toBeCloseTo(200)
    expect((150 - view.y) / view.zoom).toBeCloseTo(150)

    for (let index = 0; index < 12; index += 1) {
      expect(dispatchWheel(-240).defaultPrevented).toBe(true)
    }
    view = readViewport()
    expect(view.zoom).toBe(4)
    expect((200 - view.x) / view.zoom).toBeCloseTo(200)
    expect((150 - view.y) / view.zoom).toBeCloseTo(150)

    for (let index = 0; index < 20; index += 1) {
      expect(dispatchWheel(240).defaultPrevented).toBe(true)
    }
    view = readViewport()
    expect(view.zoom).toBe(0.25)
    expect((200 - view.x) / view.zoom).toBeCloseTo(200)
    expect((150 - view.y) / view.zoom).toBeCloseTo(150)
    expect(session.getState().content).toBe(before.content)
    expect(session.getState().dirty).toBe(false)
  })

  it('drags nodes in graph coordinates at a non-default pan and zoom', async () => {
    const { session } = await renderEditor(makeProject())
    const canvas = document.querySelector('.graph-canvas') as HTMLElement
    mockCanvasRect(canvas, { left: 0, top: 0, width: 400, height: 400 })

    dragMouse(canvas, { x: 100, y: 100 }, { x: 150, y: 130 }, 1)
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(readViewport().zoom).toBeCloseTo(1.25)

    const card = document.querySelector('[data-node-id="mat"]') as HTMLElement
    const header = within(card).getByTitle('Drag to move node')
    fireEvent.mouseDown(header, { button: 0, clientX: 100, clientY: 100 })
    fireEvent.mouseMove(window, { clientX: 200, clientY: 150 })
    expect(card.style.left).toBe('90px')
    expect(card.style.top).toBe('60px')
    expect(wireFor('connection-1').getAttribute('d')).toContain('M 320 342')

    fireEvent.mouseUp(window, { clientX: 200, clientY: 150 })
    expect(projectFromSession(session).nodes[0]).toMatchObject({ x: 90, y: 60 })
    expect(session.getState().dirty).toBe(true)
  })
})

describe('MaterialEditorApp save shortcut', () => {
  it('requests a shell save and suppresses the browser default on Ctrl+S for a clean project', async () => {
    const { editor, requestSave } = makeSaveEditor()
    const { session } = await renderEditor(makeProject(), editor)
    expect(session.getState().dirty).toBe(false)

    const event = dispatchKey(window, { key: 's', ctrlKey: true })

    expect(event.defaultPrevented).toBe(true)
    expect(requestSave).toHaveBeenCalledTimes(1)
  })

  it('treats Cmd+S like Ctrl+S', async () => {
    const { editor, requestSave } = makeSaveEditor()
    await renderEditor(makeProject(), editor)

    const event = dispatchKey(window, { key: 's', metaKey: true })

    expect(event.defaultPrevented).toBe(true)
    expect(requestSave).toHaveBeenCalledTimes(1)
  })

  it('works from focused inputs, selects, buttons, and the canvas', async () => {
    const { editor, requestSave } = makeSaveEditor()
    const project = makeProject()
    project.nodes.push({
      id: 'math',
      type: 'math',
      x: 300,
      y: 250,
      params: { operation: 'multiply' },
    })
    await renderEditor(project, editor)

    const card = document.querySelector('[data-node-id="math"]') as HTMLElement
    const targets: HTMLElement[] = [
      screen.getByLabelText('Material folder'),
      within(card).getByLabelText('Operation'),
      screen.getByRole('button', { name: 'Pan tool' }),
      document.querySelector('.graph-canvas') as HTMLElement,
    ]

    for (const target of targets) {
      target.focus()
      const event = dispatchKey(target, { key: 's', ctrlKey: true })
      expect(event.defaultPrevented).toBe(true)
    }
    expect(requestSave).toHaveBeenCalledTimes(targets.length)
  })

  it('ignores key combinations that are not the save shortcut', async () => {
    const { editor, requestSave } = makeSaveEditor()
    await renderEditor(makeProject(), editor)

    const nonSaveCombinations: KeyboardEventInit[] = [
      { key: 's' },
      { key: 'c', ctrlKey: true },
      { key: 's', altKey: true },
      { key: 's', ctrlKey: true, altKey: true },
      { key: 's', ctrlKey: true, shiftKey: true },
    ]

    for (const init of nonSaveCombinations) {
      const event = dispatchKey(window, init)
      expect(event.defaultPrevented).toBe(false)
    }
    expect(requestSave).not.toHaveBeenCalled()
  })

  it('does nothing when no editor or no requestSave is available', async () => {
    const withoutEditor = await renderEditor(makeProject())
    const noEditorEvent = dispatchKey(window, { key: 's', ctrlKey: true })
    expect(noEditorEvent.defaultPrevented).toBe(false)
    withoutEditor.unmount()

    const { editor, requestSave } = makeSaveEditor({ withRequestSave: false })
    await renderEditor(makeProject(), editor)
    const noRequestSaveEvent = dispatchKey(window, { key: 's', ctrlKey: true })
    expect(noRequestSaveEvent.defaultPrevented).toBe(false)
    expect(requestSave).not.toHaveBeenCalled()
  })

  it('does nothing once the session is disposed', async () => {
    const { editor, requestSave } = makeSaveEditor()
    const { bridge } = await renderEditor(makeProject(), editor)

    act(() => bridge.emitDispose('closed'))

    const event = dispatchKey(window, { key: 's', ctrlKey: true })
    expect(event.defaultPrevented).toBe(false)
    expect(requestSave).not.toHaveBeenCalled()
  })

  it('keeps sending content through the save handler and keeps dirty state on failure', async () => {
    const { editor, requestSave } = makeSaveEditor()
    const { bridge, session } = await renderEditor('', editor)
    fireEvent.click(screen.getByRole('button', { name: 'Generator' }))
    fireEvent.click(screen.getByRole('button', { name: 'Noise' }))
    expect(session.getState().dirty).toBe(true)

    dispatchKey(window, { key: 's', ctrlKey: true })
    expect(requestSave).toHaveBeenCalledTimes(1)
    const saveContent = await bridge.emitSaveRequest()
    expect('text' in saveContent && saveContent.text).toContain('"noise"')

    act(() => bridge.emitSaveResult({ ok: false, code: 'conflict', message: 'File changed on disk' }))
    expect(session.getState().dirty).toBe(true)
    expect(session.getState().error).toContain('conflict')
  })
})

describe('MaterialEditorApp panel auto-show', () => {
  it('requests the material-sidebar panel show after opening and on matching active-tab events', async () => {
    const auto = makeAutoShowEditor()
    await renderEditor(makeProject(), auto.editor)

    await waitFor(() =>
      expect(auto.requestPanel).toHaveBeenCalledWith(MATERIAL_PANEL_ID, 'show'),
    )
    expect(screen.getByText('Material Input')).toBeTruthy()

    act(() =>
      auto.emitActive({
        active: true,
        pluginId: 'com.mode777.exomaterial',
        path: '/materials/rock.material.json',
        instanceId: 'editor-1',
      }),
    )
    await waitFor(() => expect(auto.requestPanel).toHaveBeenCalledTimes(2))
    expect(auto.requestPanel.mock.calls.every(([, action]) => action === 'show')).toBe(true)
  })

  it('renders without an error when panel requests are unsupported', async () => {
    const auto = makeAutoShowEditor({ requestPanelSupported: false })
    await renderEditor(makeProject(), auto.editor)

    expect(auto.requestPanel).not.toHaveBeenCalled()
    expect(screen.queryByText(/Could not open the Material panel automatically/)).toBeNull()
    expect(screen.getByText('Material Input')).toBeTruthy()
    expect(document.querySelector('.editor-frame')).toBeTruthy()
  })

  it('shows an actionable non-blocking message while keeping the graph usable when a request rejects', async () => {
    const auto = makeAutoShowEditor({ requestPanelError: new Error('shell offline') })
    const { session } = await renderEditor(makeProject(), auto.editor)

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(
      /Could not open the Material panel automatically: shell offline/,
    )
    expect(alert.textContent).toMatch(/panel controls/)
    expect(screen.getByText('Material Input')).toBeTruthy()
    expect(document.querySelector('.editor-frame')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Generator' }))
    fireEvent.click(screen.getByRole('button', { name: 'Noise' }))
    expect(session.getState().dirty).toBe(true)
    expect(screen.getByRole('alert').textContent).toMatch(/Could not open the Material panel/)
  })
})
