import type {
  DisposeReason,
  FileChangedPayload,
  SaveContent,
  SaveResult,
  ShellErrorPayload,
} from '@exo/plugin-sdk'
import type { ParamActionServices } from './framework/nodeContract'
import type { GraphNode } from './graph/types'
import { listNodeRegistrations } from './framework/nodeRegistry'

export type PickMaterialFolderResult =
  | { status: 'selected'; folder: string }
  | { status: 'cancelled' }
  | { status: 'error'; error: string }

export type SessionStatus = 'loading' | 'ready' | 'error' | 'disposed'

export interface SessionState {
  path: string
  version: string
  content: string
  dirty: boolean
  status: SessionStatus
  notice: string | null
  error: string | null
}

export interface SessionBridge {
  readonly file: { path: string; version: string }
  readFile(
    path: string,
    encoding: 'utf8',
  ): Promise<{ path: string; version: string; text: string }>
  readFile(
    path: string,
    encoding: 'binary',
  ): Promise<{ path: string; version: string; bytes: ArrayBuffer }>
  readonly capabilities?: { workspaceFiles?: boolean }
  requestFiles?(options?: { multiple?: boolean }): Promise<string[]>
  mkdir?(path: string, options?: { recursive?: boolean }): Promise<{ path: string }>
  writeFile?(
    path: string,
    content: string | ArrayBuffer | ArrayBufferView,
    options?: { create?: boolean; replace?: boolean; expectedVersion?: string },
  ): Promise<{ path: string; version: string }>
  setDirty(dirty: boolean): void
  onSaveRequest(handler: (request: { id: string }) => SaveContent | Promise<SaveContent>): () => void
  onSaveResult(listener: (result: SaveResult) => void): () => void
  onFileChanged(listener: (change: FileChangedPayload) => void): () => void
  onDispose(listener: (reason: DisposeReason) => void): () => void
  onError(listener: (error: ShellErrorPayload) => void): () => void
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export class MaterialEditorSession {
  private state: SessionState
  private savedContent = ''
  private pendingSaveText: string | null = null
  private readonly listeners = new Set<() => void>()
  private readonly detachCallbacks: Array<() => void> = []
  private started = false

  constructor(private readonly bridge: SessionBridge) {
    this.state = {
      path: bridge.file.path,
      version: bridge.file.version,
      content: '',
      dirty: false,
      status: 'loading',
      notice: null,
      error: null,
    }
  }

  getState(): SessionState {
    return this.state
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  async readTextFile(path: string): Promise<{ path: string; version: string; text: string }> {
    return this.bridge.readFile(path, 'utf8')
  }

  async readBinaryFile(
    path: string,
  ): Promise<{ path: string; version: string; bytes: ArrayBuffer }> {
    return this.bridge.readFile(path, 'binary')
  }

  getParamActionServices(): ParamActionServices {
    const bridge = this.bridge
    return {
      get requestFiles() {
        const requestFiles = bridge.requestFiles
        return requestFiles ? requestFiles.bind(bridge) : undefined
      },
      readText: (path) => this.readTextFile(path),
    }
  }

  async pickMaterialFolder(): Promise<PickMaterialFolderResult> {
    const registration = listNodeRegistrations().find((candidate) =>
      candidate.definition.params.some(
        (param) =>
          param.action?.id !== undefined &&
          candidate.paramActions?.[param.action.id] !== undefined &&
          param.key === 'folder',
      ),
    )
    const param = registration?.definition.params.find(
      (candidate) => candidate.action?.id !== undefined && candidate.key === 'folder',
    )
    const actionId = param?.action?.id
    const handler =
      actionId !== undefined ? registration?.paramActions?.[actionId] : undefined
    if (!registration || !param || !handler) {
      return {
        status: 'error',
        error:
          'Workspace file selection is not available in this Exo shell. You can still enter the Material folder manually.',
      }
    }
    const node: GraphNode = {
      id: '',
      type: registration.definition.type,
      x: 0,
      y: 0,
      params: {},
    }
    const outcome = await handler({
      node,
      param,
      services: this.getParamActionServices(),
    })
    if (outcome.status === 'cancelled') return { status: 'cancelled' }
    if (outcome.status === 'error') return { status: 'error', error: outcome.error }
    const folder = outcome.patch.folder
    if (typeof folder !== 'string') {
      return { status: 'error', error: 'The material picker did not return a folder.' }
    }
    return { status: 'selected', folder }
  }

  async ensureWorkspaceDirectory(path: string): Promise<void> {
    if (this.bridge.capabilities?.workspaceFiles === false) {
      throw new Error(
        'This Exo shell does not support workspace file operations. Update Exo or use a compatible shell.',
      )
    }
    if (!this.bridge.mkdir) {
      throw new Error('Workspace file operations are not available in this session.')
    }
    await this.bridge.mkdir(path, { recursive: true })
  }

  async writeWorkspaceFile(
    path: string,
    content: ArrayBuffer | Uint8Array,
  ): Promise<{ path: string; version: string }> {
    if (this.bridge.capabilities?.workspaceFiles === false) {
      throw new Error(
        'This Exo shell does not support workspace file operations. Update Exo or use a compatible shell.',
      )
    }
    if (!this.bridge.writeFile) {
      throw new Error('Workspace file operations are not available in this session.')
    }
    return this.bridge.writeFile(path, content)
  }

  async start(): Promise<void> {
    if (this.started) return
    this.started = true

    this.detachCallbacks.push(
      this.bridge.onSaveRequest(() => {
        this.pendingSaveText = this.state.content
        return { text: this.state.content }
      }),
      this.bridge.onSaveResult((result) => this.handleSaveResult(result)),
      this.bridge.onFileChanged((change) => {
        void this.handleFileChanged(change)
      }),
      this.bridge.onDispose((reason) => this.handleDispose(reason)),
      this.bridge.onError((error) => {
        this.update({
          error: `Shell error (${error.code})${error.message ? `: ${error.message}` : ''}`,
        })
      }),
    )

    try {
      await this.loadFromDisk(null)
    } catch (error) {
      this.update({ status: 'error', error: `Could not load material project: ${messageOf(error)}` })
    }
  }

  setContent(text: string): void {
    const dirty = text !== this.savedContent
    this.update({ content: text, dirty, notice: null })
    this.bridge.setDirty(dirty)
  }

  dispose(): void {
    this.detach()
  }

  private async loadFromDisk(notice: string | null): Promise<void> {
    const content = await this.bridge.readFile(this.state.path, 'utf8')
    this.savedContent = content.text
    this.update({
      path: content.path,
      version: content.version,
      content: content.text,
      dirty: false,
      status: 'ready',
      notice,
      error: null,
    })
    this.bridge.setDirty(false)
  }

  private handleSaveResult(result: SaveResult): void {
    const requestedText = this.pendingSaveText ?? this.state.content
    this.pendingSaveText = null
    if (!result.ok) {
      this.update({
        dirty: true,
        error: `Save failed (${result.code})${result.message ? `: ${result.message}` : ''}`,
      })
      this.bridge.setDirty(true)
      return
    }
    this.savedContent = requestedText
    const dirty = this.state.content !== requestedText
    this.update({
      version: result.version,
      dirty,
      error: null,
    })
    this.bridge.setDirty(dirty)
  }

  private async handleFileChanged(change: FileChangedPayload): Promise<void> {
    const path = change.kind === 'renamed' ? change.path : this.state.path
    if (change.kind === 'deleted') {
      this.update({
        path,
        notice: 'The file was deleted on disk. Your current buffer was kept.',
      })
      return
    }
    if (this.state.dirty) {
      this.update({
        path,
        notice: 'The file changed on disk while you have unsaved edits. The buffer was kept.',
      })
      return
    }
    try {
      const content = await this.bridge.readFile(path, 'utf8')
      this.savedContent = content.text
      this.update({
        path: content.path,
        version: content.version,
        content: content.text,
        dirty: false,
        status: 'ready',
        notice: 'Reloaded from disk.',
        error: null,
      })
      this.bridge.setDirty(false)
    } catch (error) {
      this.update({ error: `Could not reload material project: ${messageOf(error)}` })
    }
  }

  private handleDispose(reason: DisposeReason): void {
    this.update({ status: 'disposed', notice: `Editor closed (${reason}).` })
    this.detach()
  }

  private detach(): void {
    for (const detach of this.detachCallbacks.splice(0)) detach()
  }

  private update(partial: Partial<SessionState>): void {
    this.state = { ...this.state, ...partial }
    for (const listener of [...this.listeners]) listener()
  }
}
