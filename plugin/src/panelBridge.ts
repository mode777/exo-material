import { useEffect, useRef, useState } from 'react'
import type {
  ActiveEditor,
  BinaryFileContent,
  EditorActivePayload,
  LocalEvent,
  LocalEventTopic,
  PanelAction,
  PanelResult,
  PluginPermission,
  ShellEvent,
  TextFileContent,
  WorkspaceFileWriteOptions,
  WorkspaceFileWriteResult,
} from '@exo/plugin-sdk'
import type { ExportWorkspaceWriter } from './export/exportMaterial'
import type { ExportSettings } from './graph/types'
import type { PreviewWorkspaceReader } from './webgpu/workspaceSources'

export const MATERIAL_STATE_TOPIC: LocalEventTopic = 'local/material-state'
export const MATERIAL_STATE_REQUEST_TOPIC: LocalEventTopic = 'local/material-state-request'
export const MATERIAL_COMMAND_TOPIC: LocalEventTopic = 'local/material-command'
export const MATERIAL_PANEL_ID = 'material-sidebar'

export interface MaterialStateSnapshot {
  instanceId: string
  path: string
  content: string
  revision: number
}

export type MaterialCommand = {
  instanceId: string
  command: 'update-export-settings'
  patch: Partial<ExportSettings>
}

export interface ActiveEditorInfo {
  instanceId: string
  path: string
}

export interface PanelBridge {
  readonly workspace: PreviewWorkspaceReader
  readonly writer: ExportWorkspaceWriter
  getActiveEditor(): ActiveEditorInfo | null
  subscribeActiveEditor(listener: (active: ActiveEditorInfo | null) => void): () => void
  subscribeState(listener: (snapshot: MaterialStateSnapshot) => void): () => void
  requestState(instanceId: string): void
  sendExportSettings(instanceId: string, patch: Partial<ExportSettings>): void
  subscribeError(listener: (message: string) => void): () => void
  getError(): string | null
  dispose(): void
}

export interface PanelViewClient {
  readonly view: { instanceId: string }
  readonly initialization: {
    readonly permissions: readonly PluginPermission[]
    readonly plugin: { id: string }
  }
  readonly activeEditor: ActiveEditor | null
  readonly capabilities: {
    readonly localEvents: boolean
    readonly editorContext: boolean
    readonly workspaceFiles: boolean
  }
  readFile(path: string, encoding: 'utf8'): Promise<TextFileContent>
  readFile(path: string, encoding: 'binary'): Promise<BinaryFileContent>
  mkdir(path: string, options?: { recursive?: boolean }): Promise<{ path: string }>
  writeFile(
    path: string,
    content: string | ArrayBuffer | ArrayBufferView,
    options?: WorkspaceFileWriteOptions,
  ): Promise<WorkspaceFileWriteResult>
  publishLocal(
    topic: LocalEventTopic,
    payload: unknown,
  ): Promise<{ topic: LocalEventTopic; seq: number }>
  subscribeLocal(topic: LocalEventTopic): Promise<{ topic: LocalEventTopic; seq: number }>
  onLocalEvent<T = unknown>(
    topic: LocalEventTopic,
    listener: (event: LocalEvent<T>) => void,
  ): () => void
  subscribe(topic: 'editor/active'): Promise<unknown>
  onEvent(
    topic: 'editor/active',
    listener: (event: ShellEvent<EditorActivePayload>) => void,
  ): () => void
}

export interface EditorPanelClient {
  readonly instanceId: string | null
  readonly initialization?: {
    readonly plugin?: {
      readonly id?: string
    }
  }
  readonly capabilities?: {
    readonly localEvents?: boolean
    readonly editorContext?: boolean
    readonly requestPanel?: boolean
  }
  publishLocal(
    topic: LocalEventTopic,
    payload: unknown,
  ): Promise<{ topic: LocalEventTopic; seq: number }>
  subscribeLocal(topic: LocalEventTopic): Promise<{ topic: LocalEventTopic; seq: number }>
  onLocalEvent<T = unknown>(
    topic: LocalEventTopic,
    listener: (event: LocalEvent<T>) => void,
  ): () => void
  requestPanel?(panel: string, action: PanelAction): Promise<PanelResult>
  requestSave?(): void
  subscribe?(topic: 'editor/active'): Promise<unknown>
  unsubscribe?(topic: 'editor/active'): void
  onEvent?(
    topic: 'editor/active',
    listener: (event: ShellEvent<EditorActivePayload>) => void,
  ): () => void
}

export interface EditorPanelSyncResult {
  statusError: string | null
}

export interface EditorPanelSyncOptions {
  editor?: EditorPanelClient | null
  path: string
  content: string
  enabled?: boolean
  applyExportSettings: (patch: Partial<ExportSettings>) => {
    path: string
    content: string
  } | null
}

export interface EditorPanelAutoShowOptions {
  editor?: EditorPanelClient | null
  path?: string
  enabled?: boolean
}

export interface EditorPanelAutoShowResult {
  statusError: string | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function parseMaterialStateSnapshot(payload: unknown): MaterialStateSnapshot | null {
  if (!isRecord(payload)) return null
  const { instanceId, path, content, revision } = payload
  if (
    typeof instanceId !== 'string' ||
    instanceId.length === 0 ||
    typeof path !== 'string' ||
    typeof content !== 'string'
  ) {
    return null
  }
  if (revision !== undefined && (typeof revision !== 'number' || !Number.isFinite(revision))) {
    return null
  }
  return {
    instanceId,
    path,
    content,
    revision: typeof revision === 'number' ? revision : 0,
  }
}

export function parseMaterialCommand(payload: unknown): MaterialCommand | null {
  if (!isRecord(payload)) return null
  if (typeof payload.instanceId !== 'string' || payload.instanceId.length === 0) return null
  if (payload.command !== 'update-export-settings') return null
  const patch = sanitizeExportSettingsPatch(payload.patch)
  if (!patch) return null
  return { instanceId: payload.instanceId, command: 'update-export-settings', patch }
}

export function sanitizeExportSettingsPatch(value: unknown): Partial<ExportSettings> | null {
  if (!isRecord(value)) return null
  const patch: Partial<ExportSettings> = {}
  if ('resolution' in value) {
    if (value.resolution !== '1k' && value.resolution !== '2k' && value.resolution !== '4k') {
      return null
    }
    patch.resolution = value.resolution
  }
  if ('format' in value) {
    if (value.format !== 'png' && value.format !== 'jpg') return null
    patch.format = value.format
  }
  if ('jpgQuality' in value) {
    if (typeof value.jpgQuality !== 'number' || !Number.isFinite(value.jpgQuality)) return null
    patch.jpgQuality = value.jpgQuality
  }
  if (Object.keys(patch).length === 0) return null
  return patch
}

function parseStateRequest(payload: unknown): string | null {
  if (!isRecord(payload) || typeof payload.instanceId !== 'string' || !payload.instanceId) {
    return null
  }
  return payload.instanceId
}

export function createViewPanelBridge(view: PanelViewClient): PanelBridge {
  let active: ActiveEditorInfo | null = view.activeEditor
    ? { instanceId: view.activeEditor.instanceId, path: view.activeEditor.path }
    : null
  const activeListeners = new Set<(active: ActiveEditorInfo | null) => void>()
  const stateListeners = new Set<(snapshot: MaterialStateSnapshot) => void>()
  const errorListeners = new Set<(message: string) => void>()
  const errors = new Set<string>()
  const detachCallbacks: Array<() => void> = []
  let localSubscribed = false
  let pendingRequest: string | null = null
  let disposed = false

  const emitError = (message: string): void => {
    errors.add(message)
    for (const listener of [...errorListeners]) listener(message)
  }

  const setActive = (next: ActiveEditorInfo | null): void => {
    if (next?.instanceId === active?.instanceId && next?.path === active?.path) return
    active = next
    for (const listener of [...activeListeners]) listener(active)
  }

  const hasLocalEvents =
    view.capabilities.localEvents &&
    view.initialization.permissions.includes('events:subscribe')

  const publishLocal = (topic: LocalEventTopic, payload: unknown, action: string): void => {
    if (!view.capabilities.localEvents) {
      emitError(
        `This Exo shell does not support plugin-local events, so the Material panel cannot ${action}. Update Exo to a shell with panel synchronization support.`,
      )
      return
    }
    if (!view.initialization.permissions.includes('events:subscribe')) {
      emitError(
        `The plugin does not have events:subscribe permission, so the Material panel cannot ${action}.`,
      )
      return
    }
    void view.publishLocal(topic, payload).catch((error: unknown) => {
      emitError(`Could not ${action}: ${messageOf(error)}`)
    })
  }

  const workspace: PreviewWorkspaceReader = {
    readText: (path) => view.readFile(path, 'utf8'),
    readBinary: (path) => view.readFile(path, 'binary'),
  }

  const ensureWorkspaceCapabilities = (): void => {
    if (!view.capabilities.workspaceFiles) {
      throw new Error(
        'This Exo shell does not support workspace file operations. Update Exo or use a compatible shell.',
      )
    }
    if (!view.initialization.permissions.includes('workspace:files')) {
      throw new Error('The plugin does not have workspace:files permission to write exports.')
    }
  }

  const writer: ExportWorkspaceWriter = {
    ensureDirectory: async (path) => {
      ensureWorkspaceCapabilities()
      await view.mkdir(path, { recursive: true })
    },
    writeFile: async (path, content) => {
      ensureWorkspaceCapabilities()
      return view.writeFile(path, content)
    },
  }

  if (!view.capabilities.localEvents) {
    emitError(
      'This Exo shell does not support plugin-local events. The Material panel cannot synchronize with the active material editor. Update Exo to continue.',
    )
  } else if (!view.initialization.permissions.includes('events:subscribe')) {
    emitError(
      'The plugin does not have events:subscribe permission. The Material panel cannot synchronize with the active material editor.',
    )
  }
  if (!view.capabilities.editorContext) {
    emitError(
      'This Exo shell does not support active editor context. The Material panel cannot identify the active material editor. Update Exo to continue.',
    )
  }

  detachCallbacks.push(
    view.onLocalEvent<unknown>(MATERIAL_STATE_TOPIC, (event) => {
      const snapshot = parseMaterialStateSnapshot(event.payload)
      if (!snapshot) return
      for (const listener of [...stateListeners]) listener(snapshot)
    }),
  )

  if (view.capabilities.editorContext) {
    detachCallbacks.push(
      view.onEvent('editor/active', (event) => {
        const payload = event.payload
        if (!isRecord(payload) || typeof payload.pluginId !== 'string') return
        if (payload.pluginId !== view.initialization.plugin.id) {
          if (payload.active === true) setActive(null)
          return
        }
        if (payload.active === false) {
          setActive(null)
          return
        }
        if (
          payload.active === true &&
          typeof payload.instanceId === 'string' &&
          typeof payload.path === 'string'
        ) {
          setActive({ instanceId: payload.instanceId, path: payload.path })
        }
      }),
    )
    void view.subscribe('editor/active').catch((error: unknown) => {
      emitError(
        `Could not subscribe to editor/active events: ${messageOf(error)}. The Material panel may not follow active editor switches.`,
      )
    })
  }

  if (hasLocalEvents && !disposed) {
    void view
      .subscribeLocal(MATERIAL_STATE_TOPIC)
      .then(() => {
        localSubscribed = true
        if (pendingRequest) {
          const instanceId = pendingRequest
          pendingRequest = null
          publishLocal(
            MATERIAL_STATE_REQUEST_TOPIC,
            { instanceId },
            'request the active material state',
          )
        }
      })
      .catch((error: unknown) => {
        emitError(
          `Could not subscribe to material state updates: ${messageOf(error)}. The Material panel may show stale data.`,
        )
      })
  }

  return {
    workspace,
    writer,
    getActiveEditor: () => active,
    subscribeActiveEditor(listener) {
      activeListeners.add(listener)
      return () => {
        activeListeners.delete(listener)
      }
    },
    subscribeState(listener) {
      stateListeners.add(listener)
      return () => {
        stateListeners.delete(listener)
      }
    },
    requestState(instanceId) {
      if (!hasLocalEvents) {
        if (view.capabilities.localEvents) {
          emitError(
            'The plugin does not have events:subscribe permission, so the Material panel cannot request the active material state.',
          )
        }
        return
      }
      if (!localSubscribed) {
        pendingRequest = instanceId
        return
      }
      publishLocal(
        MATERIAL_STATE_REQUEST_TOPIC,
        { instanceId },
        'request the active material state',
      )
    },
    sendExportSettings(instanceId, patch) {
      publishLocal(
        MATERIAL_COMMAND_TOPIC,
        { instanceId, command: 'update-export-settings', patch },
        'update export settings in the active editor',
      )
    },
    subscribeError(listener) {
      errorListeners.add(listener)
      return () => {
        errorListeners.delete(listener)
      }
    },
    getError: () => (errors.size > 0 ? [...errors].join(' ') : null),
    dispose() {
      if (disposed) return
      disposed = true
      activeListeners.clear()
      stateListeners.clear()
      errorListeners.clear()
      for (const detach of detachCallbacks.splice(0)) detach()
    },
  }
}

export function useEditorPanelSync(options: EditorPanelSyncOptions): EditorPanelSyncResult {
  const { editor, path, content, enabled = true, applyExportSettings } = options
  const [statusError, setStatusError] = useState<string | null>(null)
  const pathRef = useRef(path)
  const contentRef = useRef(content)
  const applyRef = useRef(applyExportSettings)
  const revisionRef = useRef(0)
  const publishedRef = useRef<{ key: string; path: string; content: string } | null>(null)
  pathRef.current = path
  contentRef.current = content
  applyRef.current = applyExportSettings

  const instanceId = editor?.instanceId ?? null
  const supportsLocalEvents = editor?.capabilities?.localEvents !== false
  const supportsEditorContext = editor?.capabilities?.editorContext !== false
  const canSync = Boolean(editor && instanceId && supportsLocalEvents && supportsEditorContext)

  useEffect(() => {
    if (!editor) {
      setStatusError(null)
      return
    }
    if (!instanceId) {
      setStatusError(
        'This Exo shell did not provide an editor instance id. Update Exo to synchronize the Material panel.',
      )
      return
    }
    if (!supportsLocalEvents) {
      setStatusError(
        'This Exo shell does not support plugin-local events. The Material panel cannot show live editor state.',
      )
      return
    }
    if (!supportsEditorContext) {
      setStatusError(
        'This Exo shell does not support active editor context. The Material panel cannot target this editor.',
      )
      return
    }

    let cancelled = false
    const detachCallbacks: Array<() => void> = []
    publishedRef.current = null
    const publishCurrent = () => {
      if (cancelled || !enabled) return
      const nextPath = pathRef.current
      const nextContent = contentRef.current
      const key = `${nextPath}\u0000${nextContent}`
      if (publishedRef.current?.key === key) return
      revisionRef.current += 1
      const snapshot: MaterialStateSnapshot = {
        instanceId,
        path: nextPath,
        content: nextContent,
        revision: revisionRef.current,
      }
      publishedRef.current = { key, path: nextPath, content: nextContent }
      void editor.publishLocal(MATERIAL_STATE_TOPIC, snapshot).catch((error: unknown) => {
        if (cancelled) return
        publishedRef.current = null
        setStatusError(
          `Could not publish material state to the Material panel: ${messageOf(error)}. The panel may show stale data.`,
        )
      })
    }

    detachCallbacks.push(
      editor.onLocalEvent<unknown>(MATERIAL_STATE_REQUEST_TOPIC, (event) => {
        if (parseStateRequest(event.payload) !== instanceId) return
        publishedRef.current = null
        const nextPath = pathRef.current
        const nextContent = contentRef.current
        revisionRef.current += 1
        publishedRef.current = {
          key: `${nextPath}\u0000${nextContent}`,
          path: nextPath,
          content: nextContent,
        }
        const snapshot: MaterialStateSnapshot = {
          instanceId,
          path: nextPath,
          content: nextContent,
          revision: revisionRef.current,
        }
        void editor.publishLocal(MATERIAL_STATE_TOPIC, snapshot).catch((error: unknown) => {
          if (cancelled) return
          publishedRef.current = null
          setStatusError(
            `Could not reply with material state to the Material panel: ${messageOf(error)}.`,
          )
        })
      }),
      editor.onLocalEvent<unknown>(MATERIAL_COMMAND_TOPIC, (event) => {
        const command = parseMaterialCommand(event.payload)
        if (!command || command.instanceId !== instanceId) return
        const updated = applyRef.current(command.patch)
        if (!updated) return
        revisionRef.current += 1
        publishedRef.current = {
          key: `${updated.path}\u0000${updated.content}`,
          path: updated.path,
          content: updated.content,
        }
        const snapshot: MaterialStateSnapshot = {
          instanceId,
          path: updated.path,
          content: updated.content,
          revision: revisionRef.current,
        }
        void editor.publishLocal(MATERIAL_STATE_TOPIC, snapshot).catch((error: unknown) => {
          if (cancelled) return
          setStatusError(
            `Material export settings were updated, but the panel could not be notified: ${messageOf(error)}.`,
          )
        })
      }),
    )

    void Promise.all([
      editor.subscribeLocal(MATERIAL_STATE_REQUEST_TOPIC),
      editor.subscribeLocal(MATERIAL_COMMAND_TOPIC),
    ]).catch((error: unknown) => {
      if (cancelled) return
      setStatusError(
        `Could not subscribe to Material panel messages: ${messageOf(error)}. The panel may not stay in synchronization.`,
      )
    })

    setStatusError(null)
    publishCurrent()

    return () => {
      cancelled = true
      for (const detach of detachCallbacks.splice(0)) detach()
    }
  }, [
    editor,
    instanceId,
    supportsLocalEvents,
    supportsEditorContext,
    enabled,
  ])

  useEffect(() => {
    if (!editor || !canSync || !enabled || !instanceId) return
    const client = editor
    const nextPath = path
    const nextContent = content
    const key = `${nextPath}\u0000${nextContent}`
    if (publishedRef.current?.key === key) return
    revisionRef.current += 1
    const snapshot: MaterialStateSnapshot = {
      instanceId,
      path: nextPath,
      content: nextContent,
      revision: revisionRef.current,
    }
    publishedRef.current = { key, path: nextPath, content: nextContent }
    void client.publishLocal(MATERIAL_STATE_TOPIC, snapshot).catch((error: unknown) => {
      publishedRef.current = null
      setStatusError(
        `Could not publish material state to the Material panel: ${messageOf(error)}. The panel may show stale data.`,
      )
    })
  }, [editor, canSync, enabled, instanceId, path, content])

  return { statusError }
}

export function useEditorPanelAutoShow(
  options: EditorPanelAutoShowOptions,
): EditorPanelAutoShowResult {
  const { editor, enabled = true } = options
  const [requestError, setRequestError] = useState<string | null>(null)
  const [subscribeError, setSubscribeError] = useState<string | null>(null)
  const inFlightRef = useRef<Promise<void> | null>(null)

  const instanceId = editor?.instanceId ?? null
  const pluginId = editor?.initialization?.plugin?.id ?? null
  const supportsRequestPanel =
    editor?.capabilities?.requestPanel === true && typeof editor.requestPanel === 'function'
  const supportsEditorContext = editor?.capabilities?.editorContext !== false

  useEffect(() => {
    setRequestError(null)
    setSubscribeError(null)
    inFlightRef.current = null
    if (!editor || !enabled || !supportsRequestPanel) return

    let cancelled = false
    const client = editor
    const requestFailureMessage = (error: unknown): string =>
      `Could not open the Material panel automatically: ${messageOf(error)}. You can open it from Exo's panel controls.`
    const subscribeFailureMessage = (error: unknown): string =>
      `Could not subscribe to editor/active events: ${messageOf(error)}. The Material panel may not follow active editor switches.`

    const requestShow = () => {
      if (cancelled || inFlightRef.current) return
      let requested: Promise<PanelResult>
      try {
        requested = Promise.resolve(client.requestPanel!(MATERIAL_PANEL_ID, 'show'))
      } catch (error) {
        setRequestError(requestFailureMessage(error))
        return
      }
      const request = requested.then(
        () => {
          if (!cancelled) setRequestError(null)
        },
        (error: unknown) => {
          if (!cancelled) setRequestError(requestFailureMessage(error))
        },
      )
      inFlightRef.current = request
      void request.then(() => {
        if (inFlightRef.current === request) inFlightRef.current = null
      })
    }

    const detachCallbacks: Array<() => void> = []
    let subscribed = false
    if (
      supportsEditorContext &&
      instanceId &&
      pluginId &&
      typeof client.onEvent === 'function' &&
      typeof client.subscribe === 'function'
    ) {
      let active = false
      detachCallbacks.push(
        client.onEvent!('editor/active', (event) => {
          const payload = event.payload
          if (!isRecord(payload) || typeof payload.pluginId !== 'string') return
          if (
            payload.active === true &&
            payload.pluginId === pluginId &&
            payload.instanceId === instanceId
          ) {
            if (active) return
            active = true
            requestShow()
            return
          }
          active = false
        }),
      )
      subscribed = true
      let subscribing: Promise<unknown>
      try {
        subscribing = Promise.resolve(client.subscribe!('editor/active'))
      } catch (error) {
        subscribing = Promise.reject(error)
      }
      void subscribing.catch((error: unknown) => {
        if (cancelled) return
        setSubscribeError(subscribeFailureMessage(error))
      })
    }

    requestShow()

    return () => {
      cancelled = true
      inFlightRef.current = null
      for (const detach of detachCallbacks.splice(0)) detach()
      if (subscribed && typeof client.unsubscribe === 'function') {
        client.unsubscribe('editor/active')
      }
    }
  }, [
    editor,
    enabled,
    instanceId,
    pluginId,
    supportsRequestPanel,
    supportsEditorContext,
  ])

  return { statusError: requestError ?? subscribeError }
}
