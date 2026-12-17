// @vitest-environment jsdom
import type {
  EditorActivePayload,
  LocalEvent,
  LocalEventTopic,
  PanelAction,
  PanelResult,
  PluginPermission,
  ShellEvent,
} from '@exo/plugin-sdk'
import { act, renderHook, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { serializeProject, updateExportSettings } from './graph/project'
import type { MaterialProject } from './graph/types'
import {
  createViewPanelBridge,
  MATERIAL_COMMAND_TOPIC,
  MATERIAL_PANEL_ID,
  MATERIAL_STATE_REQUEST_TOPIC,
  MATERIAL_STATE_TOPIC,
  useEditorPanelAutoShow,
  useEditorPanelSync,
  type EditorPanelClient,
  type PanelViewClient,
} from './panelBridge'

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

class FakeViewClient implements PanelViewClient {
  readonly view = { instanceId: 'panel-1' }
  readonly initialization = {
    permissions: ['workspace:read', 'workspace:files', 'events:subscribe'] as PluginPermission[],
    plugin: { id: 'com.mode777.exomaterial' },
  }
  activeEditor = {
    pluginId: 'com.mode777.exomaterial',
    path: '/materials/rock.material.json',
    instanceId: 'editor-1',
  }
  capabilities = { localEvents: true, editorContext: true, workspaceFiles: true }
  readonly published: Array<{ topic: LocalEventTopic; payload: unknown }> = []
  readonly subscribed: string[] = []
  readonly localListeners = new Map<LocalEventTopic, Set<(event: LocalEvent) => void>>()
  readonly eventListeners = new Map<string, Set<(event: ShellEvent<EditorActivePayload>) => void>>()
  publishLocal = vi.fn(async (topic: LocalEventTopic, payload: unknown) => {
    this.published.push({ topic, payload })
    return { topic, seq: this.published.length }
  })
  subscribeLocal = vi.fn(async (topic: LocalEventTopic) => {
    this.subscribed.push(topic)
    return { topic, seq: 1 }
  })
  onLocalEvent = vi.fn((topic: LocalEventTopic, listener: (event: LocalEvent) => void) => {
    let set = this.localListeners.get(topic)
    if (!set) {
      set = new Set()
      this.localListeners.set(topic, set)
    }
    set.add(listener)
    return () => set?.delete(listener)
  })
  subscribe = vi.fn(async () => ({ seq: 1 }))
  onEvent = vi.fn((topic: 'editor/active', listener: (event: ShellEvent<EditorActivePayload>) => void) => {
    let set = this.eventListeners.get(topic)
    if (!set) {
      set = new Set()
      this.eventListeners.set(topic, set)
    }
    set.add(listener)
    return () => set?.delete(listener)
  })
  readFile: PanelViewClient['readFile'] = vi.fn(
    async (path: string, encoding: 'utf8' | 'binary') => {
      if (encoding === 'binary') {
        return { path, version: 'v1', bytes: new ArrayBuffer(0) }
      }
      return { path, version: 'v1', text: '{}' }
    },
  ) as unknown as PanelViewClient['readFile']
  mkdir = vi.fn(async (path: string) => ({ path }))
  writeFile = vi.fn(async (path: string) => ({ path, version: 'v1' }))

  emitLocal(topic: LocalEventTopic, payload: unknown): void {
    const event = { topic, seq: 1, payload, from: 'editor-1' } as LocalEvent
    for (const listener of [...(this.localListeners.get(topic) ?? [])]) listener(event)
  }

  emitActive(payload: EditorActivePayload): void {
    const event = { topic: 'editor/active', seq: 1, payload } as ShellEvent<EditorActivePayload>
    for (const listener of [...(this.eventListeners.get('editor/active') ?? [])]) listener(event)
  }
}

class FakeEditorClient implements EditorPanelClient {
  readonly instanceId = 'editor-1'
  readonly initialization = { plugin: { id: 'com.mode777.exomaterial' } }
  readonly capabilities = { localEvents: true, editorContext: true, requestPanel: true }
  readonly published: Array<{ topic: LocalEventTopic; payload: unknown }> = []
  readonly subscribed: string[] = []
  readonly localListeners = new Map<LocalEventTopic, Set<(event: LocalEvent) => void>>()
  readonly eventListeners = new Map<string, Set<(event: ShellEvent<EditorActivePayload>) => void>>()
  publishLocal = vi.fn(async (topic: LocalEventTopic, payload: unknown) => {
    this.published.push({ topic, payload })
    return { topic, seq: this.published.length }
  })
  subscribeLocal = vi.fn(async (topic: LocalEventTopic) => {
    this.subscribed.push(topic)
    return { topic, seq: 1 }
  })
  onLocalEvent = vi.fn((topic: LocalEventTopic, listener: (event: LocalEvent) => void) => {
    let set = this.localListeners.get(topic)
    if (!set) {
      set = new Set()
      this.localListeners.set(topic, set)
    }
    set.add(listener)
    return () => set?.delete(listener)
  })
  requestPanel = vi.fn(
    async (panel: string, action: PanelAction): Promise<PanelResult> => ({
      panel,
      open: action !== 'hide',
    }),
  )
  subscribe = vi.fn(async (topic: 'editor/active') => ({ topic, seq: 1 }))
  unsubscribe = vi.fn(() => undefined)
  onEvent = vi.fn((topic: 'editor/active', listener: (event: ShellEvent<EditorActivePayload>) => void) => {
    let set = this.eventListeners.get(topic)
    if (!set) {
      set = new Set()
      this.eventListeners.set(topic, set)
    }
    set.add(listener)
    return () => set?.delete(listener)
  })

  emitLocal(topic: LocalEventTopic, payload: unknown): void {
    const event = { topic, seq: 1, payload, from: 'panel-1' } as LocalEvent
    for (const listener of [...(this.localListeners.get(topic) ?? [])]) listener(event)
  }

  emitActive(payload: EditorActivePayload): void {
    const event = { topic: 'editor/active', seq: 1, payload } as ShellEvent<EditorActivePayload>
    for (const listener of [...(this.eventListeners.get('editor/active') ?? [])]) listener(event)
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('createViewPanelBridge', () => {
  it('tracks active editor context and requests state from the active instance', async () => {
    const view = new FakeViewClient()
    const bridge = createViewPanelBridge(view)
    const states: unknown[] = []
    const activeChanges: unknown[] = []
    bridge.subscribeState((snapshot) => states.push(snapshot))
    bridge.subscribeActiveEditor((active) => activeChanges.push(active))

    await waitFor(() => expect(view.subscribed).toContain(MATERIAL_STATE_TOPIC))
    bridge.requestState('editor-1')
    await waitFor(() =>
      expect(view.published).toContainEqual({
        topic: MATERIAL_STATE_REQUEST_TOPIC,
        payload: { instanceId: 'editor-1' },
      }),
    )

    view.emitLocal(MATERIAL_STATE_TOPIC, {
      instanceId: 'editor-1',
      path: '/materials/rock.material.json',
      content: '{"schemaVersion":1}',
      revision: 1,
    })
    expect(states).toHaveLength(1)

    view.emitActive({
      active: true,
      pluginId: 'com.mode777.exomaterial',
      path: '/materials/other.material.json',
      instanceId: 'editor-2',
    })
    expect(activeChanges.at(-1)).toEqual({
      instanceId: 'editor-2',
      path: '/materials/other.material.json',
    })
    view.emitActive({ active: false, pluginId: 'com.mode777.exomaterial' })
    expect(activeChanges.at(-1)).toBeNull()
    bridge.dispose()
  })

  it('surfaces local-event, editor-context and publish failures', async () => {
    const view = new FakeViewClient()
    view.capabilities.localEvents = false
    view.capabilities.editorContext = false
    const bridge = createViewPanelBridge(view)
    const errors: string[] = []
    bridge.subscribeError((message) => errors.push(message))
    expect(bridge.getError()).toMatch(/plugin-local events/)
    expect(bridge.getError()).toMatch(/active editor context/)
    expect(errors).toEqual([])
    bridge.requestState('editor-1')
    expect(bridge.getError()).toMatch(/plugin-local events/)
    bridge.dispose()

    const failingView = new FakeViewClient()
    failingView.publishLocal = vi.fn(async () => {
      throw new Error('payload too large')
    })
    const failing = createViewPanelBridge(failingView)
    const messages: string[] = []
    failing.subscribeError((message) => messages.push(message))
    await waitFor(() => expect(failingView.subscribed).toContain(MATERIAL_STATE_TOPIC))
    failing.sendExportSettings('editor-1', { resolution: '4k' })
    await waitFor(() => expect(messages.some((message) => message.includes('payload too large'))).toBe(true))
    failing.dispose()
  })

  it('wires workspace reads/writes and reports workspace capability/permission errors', async () => {
    const view = new FakeViewClient()
    const bridge = createViewPanelBridge(view)
    await bridge.workspace.readText('/materials/rock/metadata.json')
    expect(view.readFile).toHaveBeenCalledWith('/materials/rock/metadata.json', 'utf8')
    await bridge.workspace.readBinary('/materials/rock/diff.png')
    expect(view.readFile).toHaveBeenCalledWith('/materials/rock/diff.png', 'binary')
    await bridge.writer.ensureDirectory('/materials/rock')
    expect(view.mkdir).toHaveBeenCalledWith('/materials/rock', { recursive: true })
    const bytes = new Uint8Array([1, 2, 3])
    await bridge.writer.writeFile('/materials/rock/rock_diff_2k.png', bytes)
    expect(view.writeFile).toHaveBeenCalledWith('/materials/rock/rock_diff_2k.png', bytes)

    view.capabilities.workspaceFiles = false
    await expect(bridge.writer.ensureDirectory('/materials/rock')).rejects.toThrow(
      /does not support workspace file operations/,
    )
    await expect(bridge.writer.writeFile('/materials/rock/a.png', bytes)).rejects.toThrow(
      /does not support workspace file operations/,
    )

    view.capabilities.workspaceFiles = true
    view.initialization.permissions = ['workspace:read', 'events:subscribe']
    await expect(bridge.writer.ensureDirectory('/materials/rock')).rejects.toThrow(
      /workspace:files permission/,
    )
    bridge.dispose()
  })
})

describe('useEditorPanelSync', () => {
  function setup() {
    const editor = new FakeEditorClient()
    let project = makeProject()
    let content = serializeProject(project)
    const applyExportSettings = vi.fn((patch: { resolution?: '1k' | '2k' | '4k' }) => {
      project = updateExportSettings(project, patch)
      content = serializeProject(project)
      return { path: '/materials/rock.material.json', content }
    })
    return { editor, applyExportSettings, getContent: () => content, getProject: () => project }
  }

  it('publishes live snapshots, answers state requests and applies export-settings commands', async () => {
    const { editor, applyExportSettings } = setup()
    const initial = serializeProject(makeProject())
    const { rerender } = renderHook(
      ({ content }) =>
        useEditorPanelSync({
          editor,
          path: '/materials/rock.material.json',
          content,
          applyExportSettings,
        }),
      { initialProps: { content: initial } },
    )
    await waitFor(() => expect(editor.subscribed).toEqual(
      expect.arrayContaining([MATERIAL_STATE_REQUEST_TOPIC, MATERIAL_COMMAND_TOPIC]),
    ))
    await waitFor(() =>
      expect(editor.published.some((item) => item.topic === MATERIAL_STATE_TOPIC)).toBe(true),
    )
    const firstSnapshot = editor.published.find((item) => item.topic === MATERIAL_STATE_TOPIC)
      ?.payload as { content: string; instanceId: string; revision: number }
    expect(firstSnapshot.instanceId).toBe('editor-1')
    expect(firstSnapshot.content).toBe(initial)

    const editedProject = makeProject()
    editedProject.nodes[0].params.angle = 45
    const edited = serializeProject(editedProject)
    act(() => {
      rerender({ content: edited })
    })
    await waitFor(() =>
      expect(
        editor.published
          .filter((item) => item.topic === MATERIAL_STATE_TOPIC)
          .some((item) => (item.payload as { content: string }).content === edited),
      ).toBe(true),
    )

    editor.published.length = 0
    editor.emitLocal(MATERIAL_STATE_REQUEST_TOPIC, { instanceId: 'editor-1' })
    await waitFor(() =>
      expect(editor.published.some((item) => item.topic === MATERIAL_STATE_TOPIC)).toBe(true),
    )
    expect((editor.published.at(-1)?.payload as { content: string }).content).toBe(edited)

    editor.published.length = 0
    editor.emitLocal(MATERIAL_COMMAND_TOPIC, {
      instanceId: 'editor-other',
      command: 'update-export-settings',
      patch: { resolution: '4k' },
    })
    expect(applyExportSettings).not.toHaveBeenCalled()

    editor.emitLocal(MATERIAL_COMMAND_TOPIC, {
      instanceId: 'editor-1',
      command: 'update-export-settings',
      patch: { resolution: '4k' },
    })
    expect(applyExportSettings).toHaveBeenCalledWith({ resolution: '4k' })
    await waitFor(() =>
      expect(
        editor.published.some(
          (item) =>
            item.topic === MATERIAL_STATE_TOPIC &&
            (item.payload as { content: string }).content.includes('"resolution": "4k"'),
        ),
      ).toBe(true),
    )
  })

  it('reports missing capabilities, missing instance id and publish failures', async () => {
    const editor = new FakeEditorClient()
    const { result, rerender } = renderHook(
      ({ client }) =>
        useEditorPanelSync({
          editor: client,
          path: '/materials/rock.material.json',
          content: serializeProject(makeProject()),
          applyExportSettings: () => null,
        }),
      { initialProps: { client: editor as EditorPanelClient | null } },
    )
    expect(result.current.statusError).toBeNull()

    const noInstance = Object.assign(new FakeEditorClient(), { instanceId: null })
    rerender({ client: noInstance })
    await waitFor(() =>
      expect(result.current.statusError).toMatch(/did not provide an editor instance id/),
    )

    const noLocal = new FakeEditorClient()
    noLocal.capabilities.localEvents = false
    rerender({ client: noLocal })
    await waitFor(() =>
      expect(result.current.statusError).toMatch(/does not support plugin-local events/),
    )

    const noContext = new FakeEditorClient()
    noContext.capabilities.editorContext = false
    rerender({ client: noContext })
    await waitFor(() =>
      expect(result.current.statusError).toMatch(/does not support active editor context/),
    )

    const failing = new FakeEditorClient()
    failing.publishLocal = vi.fn(async () => {
      throw new Error('too-large')
    })
    rerender({ client: failing })
    await waitFor(() => expect(result.current.statusError).toMatch(/too-large/))
  })
})

describe('useEditorPanelAutoShow', () => {
  const activeHere: EditorActivePayload = {
    active: true,
    pluginId: 'com.mode777.exomaterial',
    path: '/materials/rock.material.json',
    instanceId: 'editor-1',
  }

  it('requests the Material panel show when ready and cleans up without hiding', async () => {
    const editor = new FakeEditorClient()
    const { unmount } = renderHook(() =>
      useEditorPanelAutoShow({
        editor,
        path: '/materials/rock.material.json',
        enabled: true,
      }),
    )

    await waitFor(() =>
      expect(editor.requestPanel).toHaveBeenCalledWith(MATERIAL_PANEL_ID, 'show'),
    )
    expect(editor.subscribe).toHaveBeenCalledWith('editor/active')

    unmount()

    expect(editor.unsubscribe).toHaveBeenCalledWith('editor/active')
    expect(editor.requestPanel).toHaveBeenCalledTimes(1)
    expect(editor.requestPanel.mock.calls.every(([, action]) => action === 'show')).toBe(true)
  })

  it('waits until enabled before revealing the panel', () => {
    const editor = new FakeEditorClient()
    const { rerender } = renderHook(
      ({ enabled }) => useEditorPanelAutoShow({ editor, enabled }),
      { initialProps: { enabled: false } },
    )

    expect(editor.requestPanel).not.toHaveBeenCalled()

    rerender({ enabled: true })

    expect(editor.requestPanel).toHaveBeenCalledWith(MATERIAL_PANEL_ID, 'show')
  })

  it('requests show on matching active events and ignores other surfaces or instances', async () => {
    const editor = new FakeEditorClient()
    renderHook(() => useEditorPanelAutoShow({ editor, enabled: true }))
    await waitFor(() => expect(editor.requestPanel).toHaveBeenCalledTimes(1))

    act(() => editor.emitActive(activeHere))
    await waitFor(() => expect(editor.requestPanel).toHaveBeenCalledTimes(2))

    act(() => {
      editor.emitActive({
        active: true,
        pluginId: 'com.other.plugin',
        path: '/materials/rock.material.json',
        instanceId: 'editor-1',
      })
      editor.emitActive({
        active: true,
        pluginId: 'com.mode777.exomaterial',
        path: '/materials/other.material.json',
        instanceId: 'editor-2',
      })
      editor.emitActive({ active: false, pluginId: 'com.mode777.exomaterial' })
    })
    await Promise.resolve()
    expect(editor.requestPanel).toHaveBeenCalledTimes(2)
  })

  it('re-shows after switching away and back, but suppresses repeated active events', async () => {
    const editor = new FakeEditorClient()
    renderHook(() => useEditorPanelAutoShow({ editor, enabled: true }))
    await waitFor(() => expect(editor.requestPanel).toHaveBeenCalledTimes(1))

    act(() => editor.emitActive(activeHere))
    await waitFor(() => expect(editor.requestPanel).toHaveBeenCalledTimes(2))

    act(() => {
      editor.emitActive(activeHere)
      editor.emitActive(activeHere)
    })
    await Promise.resolve()
    expect(editor.requestPanel).toHaveBeenCalledTimes(2)

    act(() => {
      editor.emitActive({ active: false, pluginId: 'com.mode777.exomaterial' })
      editor.emitActive(activeHere)
    })
    await waitFor(() => expect(editor.requestPanel).toHaveBeenCalledTimes(3))
  })

  it('coalesces in-flight show requests and allows a later activation after settling', async () => {
    const editor = new FakeEditorClient()
    const first = deferred<PanelResult>()
    editor.requestPanel = vi.fn(() => first.promise)
    renderHook(() => useEditorPanelAutoShow({ editor, enabled: true }))

    expect(editor.requestPanel).toHaveBeenCalledTimes(1)
    act(() => editor.emitActive(activeHere))
    expect(editor.requestPanel).toHaveBeenCalledTimes(1)

    await act(async () => {
      first.resolve({ panel: MATERIAL_PANEL_ID, open: true })
      await first.promise
      await Promise.resolve()
      await Promise.resolve()
    })

    act(() => {
      editor.emitActive({ active: false, pluginId: 'com.mode777.exomaterial' })
      editor.emitActive(activeHere)
    })
    await waitFor(() => expect(editor.requestPanel).toHaveBeenCalledTimes(2))
  })

  it('skips auto-show silently when panel requests are unavailable', async () => {
    const noCapability = new FakeEditorClient()
    noCapability.capabilities.requestPanel = false
    const first = renderHook(() =>
      useEditorPanelAutoShow({ editor: noCapability, enabled: true }),
    )
    await act(async () => {
      await Promise.resolve()
    })
    expect(noCapability.requestPanel).not.toHaveBeenCalled()
    expect(noCapability.subscribe).not.toHaveBeenCalled()
    expect(first.result.current.statusError).toBeNull()
    first.unmount()

    const noMethod = Object.assign(new FakeEditorClient(), {
      requestPanel: undefined,
    }) as unknown as EditorPanelClient
    const second = renderHook(() => useEditorPanelAutoShow({ editor: noMethod, enabled: true }))
    await act(async () => {
      await Promise.resolve()
    })
    expect(second.result.current.statusError).toBeNull()
  })

  it('shows an actionable message on request failure and clears it after a later success', async () => {
    const editor = new FakeEditorClient()
    editor.requestPanel = vi
      .fn()
      .mockRejectedValueOnce(new Error('denied'))
      .mockResolvedValueOnce({ panel: MATERIAL_PANEL_ID, open: true })
    const { result } = renderHook(() => useEditorPanelAutoShow({ editor, enabled: true }))

    await waitFor(() =>
      expect(result.current.statusError).toMatch(
        /Could not open the Material panel automatically: denied/,
      ),
    )
    expect(result.current.statusError).toMatch(/Exo's panel controls/)

    act(() => editor.emitActive(activeHere))
    await waitFor(() => expect(editor.requestPanel).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(result.current.statusError).toBeNull())
  })

  it('reports subscription failures without blocking the initial reveal', async () => {
    const editor = new FakeEditorClient()
    editor.subscribe = vi.fn(async () => {
      throw new Error('no events')
    })
    const { result } = renderHook(() => useEditorPanelAutoShow({ editor, enabled: true }))

    await waitFor(() =>
      expect(editor.requestPanel).toHaveBeenCalledWith(MATERIAL_PANEL_ID, 'show'),
    )
    await waitFor(() =>
      expect(result.current.statusError).toMatch(
        /Could not subscribe to editor\/active events: no events/,
      ),
    )
  })

  it('detaches the active-event listener on cleanup', async () => {
    const editor = new FakeEditorClient()
    const { unmount } = renderHook(() => useEditorPanelAutoShow({ editor, enabled: true }))
    await waitFor(() => expect(editor.requestPanel).toHaveBeenCalledTimes(1))

    unmount()
    act(() => editor.emitActive(activeHere))
    await Promise.resolve()

    expect(editor.requestPanel).toHaveBeenCalledTimes(1)
    expect(editor.requestPanel).not.toHaveBeenCalledWith(MATERIAL_PANEL_ID, 'hide')
  })
})
