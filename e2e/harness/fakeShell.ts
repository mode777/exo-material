import {
  buildEnvelope,
  isEnvelope,
  isEventTopic,
  isLocalEventTopic,
  type ActiveEditor,
  type EditorActivePayload,
  type EditorCapabilities,
  type EditorInit,
  type Envelope,
  type PanelResult,
  type PluginMode,
  type PluginPermission,
  type RegistrationAck,
  type RegistrationCapabilities,
  type RegistrationInit,
  type SaveResult,
  type ShellErrorCode,
  type ShellInit,
  type ThemeName,
  type ViewInit,
} from '@exo/plugin-sdk'
import {
  FakeWorkspace,
  ShellRequestError,
  WORKSPACE_NAME,
  type WorkspaceFileSummary,
} from './workspace'

const PLUGIN_ID = 'com.mode777.exomaterial'
const PLUGIN_VERSION = '0.1.0'
const SHELL_VERSION = '0.14.0'
const MAX_LIMIT_BYTES = 8 * 1024 * 1024

const PERMISSIONS: PluginPermission[] = [
  'workspace:read',
  'workspace:write',
  'workspace:files',
  'events:subscribe',
]

const CAPABILITIES: EditorCapabilities = {
  read: true,
  write: true,
  requestFiles: true,
  filePicker: true,
  createFile: true,
  workspaceFiles: true,
  directoryListing: true,
  localEvents: true,
  openFile: true,
  openView: true,
  requestPanel: true,
  commands: true,
  editorContext: true,
}

const REGISTRATION_CAPABILITIES: RegistrationCapabilities = {
  localEvents: true,
  newFiles: true,
  bottomPanel: true,
}

const THEMES: ThemeName[] = ['dark', 'light', 'high-contrast']

type FrameKind = 'register' | 'editor' | 'panel'
type FileChangeKind = 'created' | 'changed' | 'deleted' | 'renamed'

interface FrameSession {
  sessionId: string
  kind: FrameKind
  mode: PluginMode
  iframe: HTMLIFrameElement
  subscriptions: Set<string>
  handshakeComplete: boolean
  instanceId?: string
  path?: string
}

interface EditorState {
  instanceId: string
  path: string
  sessionId: string
  handshakeComplete: boolean
  initialized: boolean
  dirty: boolean
  version: string | null
  saveRequests: number
  lastSaveResult: SaveResult | null
  pendingSaveId: string | null
}

interface PanelState {
  mounted: boolean
  visible: boolean
  sessionId: string | null
  instanceId: string | null
  mode: 'view' | null
  handshakeComplete: boolean
  initialized: boolean
  snapshotReceived: boolean
  initializedActiveEditor: ActiveEditor | null
}

interface RegistrationState {
  fileEditors: Array<{ glob: string; entry: string; label?: string }>
  panels: string[]
  contentViews: string[]
  commands: string[]
  newFiles: string[]
  completed: boolean
  ack: RegistrationAck | null
}

interface SaveFailure {
  code: ShellErrorCode
  message: string
}

interface SerializedProtocolLogEntry {
  direction: 'in' | 'out'
  kind: FrameKind
  type: string
}

interface SerializedPublishedLogEntry {
  topic: string
  seq: number
  from: string
  fromKind: FrameKind
  recipients: FrameKind[]
}

interface SerializedEditorState {
  instanceId: string
  path: string
  sessionId: string
  handshakeComplete: boolean
  initialized: boolean
  dirty: boolean
  version: string | null
  active: boolean
  subscriptions: string[]
  saveRequests: number
  lastSaveResult: SaveResult | null
}

export interface HarnessState {
  harnessOrigin: string
  pluginOrigin: string
  theme: ThemeName
  workspace: {
    name: string
    files: WorkspaceFileSummary[]
    directories: string[]
  }
  registrations: {
    fileEditors: Array<{ glob: string; entry: string; label?: string }>
    panels: string[]
    contentViews: string[]
    commands: string[]
    newFiles: string[]
    completed: boolean
    ack: RegistrationAck | null
  }
  editors: SerializedEditorState[]
  activeEditor: ActiveEditor | null
  panel: {
    mounted: boolean
    visible: boolean
    sessionId: string | null
    instanceId: string | null
    mode: 'view' | null
    handshakeComplete: boolean
    initialized: boolean
    snapshotReceived: boolean
    initializedActiveEditor: ActiveEditor | null
    subscriptions: string[]
  }
  published: SerializedPublishedLogEntry[]
  protocolLog: SerializedProtocolLogEntry[]
}

export interface FakeShellOptions {
  host: HTMLElement
  harnessOrigin: string
  pluginOrigin: string
  fixtures: { valid: string; invalid: string }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeWorkspacePath(input: string): string {
  let value = input.replace(/\\/g, '/')
  if (!value.startsWith('/')) value = `/${value}`
  value = value.replace(/\/+/g, '/')
  if (value.length > 1) value = value.replace(/\/+$/, '')
  return value
}

function emptyRegistration(): RegistrationState {
  return {
    fileEditors: [],
    panels: [],
    contentViews: [],
    commands: [],
    newFiles: [],
    completed: false,
    ack: null,
  }
}

function emptyPanel(): PanelState {
  return {
    mounted: false,
    visible: false,
    sessionId: null,
    instanceId: null,
    mode: null,
    handshakeComplete: false,
    initialized: false,
    snapshotReceived: false,
    initializedActiveEditor: null,
  }
}

function cloneActiveEditor(active: ActiveEditor | null): ActiveEditor | null {
  return active ? { ...active } : null
}

function parseSaveContent(
  payload: unknown,
): { text: string } | { bytes: Uint8Array } | null {
  if (!isRecord(payload)) return null
  if (Object.keys(payload).length !== 1) return null
  if (typeof payload.text === 'string') return { text: payload.text }
  if (payload.bytes instanceof ArrayBuffer) {
    return { bytes: new Uint8Array(payload.bytes.slice(0)) }
  }
  if (ArrayBuffer.isView(payload.bytes)) {
    const raw = payload.bytes
    const copy = new Uint8Array(raw.byteLength)
    copy.set(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength))
    return { bytes: copy }
  }
  return null
}

export class FakeShell {
  readonly workspace: FakeWorkspace
  private readonly sessions = new Map<string, FrameSession>()
  private readonly editors = new Map<string, EditorState>()
  private registration = emptyRegistration()
  private panel = emptyPanel()
  private activeEditor: ActiveEditor | null = null
  private theme: ThemeName = 'dark'
  private readonly eventSequence = new Map<string, number>()
  private readonly publishedLog: SerializedPublishedLogEntry[] = []
  private readonly protocolLog: SerializedProtocolLogEntry[] = []
  private readonly saveFailures: SaveFailure[] = []
  private frameCounter = 0
  private editorCounter = 0
  private saveCounter = 0

  constructor(private readonly options: FakeShellOptions) {
    this.workspace = new FakeWorkspace(options.fixtures)
    window.addEventListener('message', this.onWindowMessage)
  }

  reset(): void {
    this.options.host.replaceChildren()
    this.sessions.clear()
    this.editors.clear()
    this.registration = emptyRegistration()
    this.panel = emptyPanel()
    this.activeEditor = null
    this.theme = 'dark'
    this.eventSequence.clear()
    this.publishedLog.length = 0
    this.protocolLog.length = 0
    this.saveFailures.length = 0
    this.frameCounter = 0
    this.editorCounter = 0
    this.saveCounter = 0
    this.workspace.reset()
  }

  private readonly onWindowMessage = (event: MessageEvent): void => {
    if (event.origin !== this.options.pluginOrigin) return
    let session: FrameSession | undefined
    for (const candidate of this.sessions.values()) {
      if (candidate.iframe.contentWindow === event.source) {
        session = candidate
        break
      }
    }
    if (!session) return
    if (!isEnvelope(event.data)) return
    this.logProtocol('in', session.kind, event.data.type)
    this.handleEnvelope(session, event.data)
  }

  private logProtocol(direction: 'in' | 'out', kind: FrameKind, type: string): void {
    this.protocolLog.push({ direction, kind, type })
    if (this.protocolLog.length > 500) this.protocolLog.shift()
  }

  private frameSession(sessionId: string): FrameSession | undefined {
    return this.sessions.get(sessionId)
  }

  private sendToSession(session: FrameSession, envelope: Envelope): void {
    const target = session.iframe.contentWindow
    if (!target) return
    target.postMessage(envelope, this.options.pluginOrigin)
    this.logProtocol('out', session.kind, envelope.type)
  }

  private reply(
    session: FrameSession,
    type: string,
    replyTo: string | undefined,
    payload: unknown,
  ): void {
    if (!replyTo) return
    this.sendToSession(session, buildEnvelope(type, payload, { replyTo }))
  }

  private sendShellError(
    session: FrameSession,
    replyTo: string | undefined,
    code: ShellErrorCode,
    message: string,
  ): void {
    const payload = { code, message }
    if (replyTo) {
      this.reply(session, 'shell/error', replyTo, payload)
    } else {
      this.sendToSession(session, buildEnvelope('shell/error', payload))
    }
  }

  private buildPluginUrl(page: string, mode: PluginMode, sessionId: string): string {
    const params = new URLSearchParams()
    params.set('exo-host', this.options.harnessOrigin)
    params.set('exo-mode', mode)
    params.set('exo-session', sessionId)
    return `${this.options.pluginOrigin}/exo-material/${page}#${params.toString()}`
  }

  private createFrame(
    kind: FrameKind,
    id: string,
    title: string,
    page: string,
    mode: PluginMode,
    sessionId: string,
  ): { iframe: HTMLIFrameElement; session: FrameSession } {
    const iframe = document.createElement('iframe')
    iframe.id = id
    iframe.dataset.frameKind = kind
    iframe.title = title
    iframe.src = this.buildPluginUrl(page, mode, sessionId)
    this.options.host.appendChild(iframe)
    const session: FrameSession = {
      sessionId,
      kind,
      mode,
      iframe,
      subscriptions: new Set(),
      handshakeComplete: false,
    }
    this.sessions.set(sessionId, session)
    return { iframe, session }
  }

  private removeRegisterFrame(): void {
    for (const session of [...this.sessions.values()]) {
      if (session.kind !== 'register') continue
      session.iframe.remove()
      this.sessions.delete(session.sessionId)
    }
  }

  connectRegistration(): string {
    this.removeRegisterFrame()
    this.registration = emptyRegistration()
    this.frameCounter += 1
    const sessionId = `session-register-${this.frameCounter}`
    this.createFrame(
      'register',
      'registration-frame',
      'Exo Material registration frame',
      'plugin.html',
      'register',
      sessionId,
    )
    return sessionId
  }

  openEditor(path: string, options: { active?: boolean } = {}): string {
    const normalized = normalizeWorkspacePath(path)
    this.editorCounter += 1
    const instanceId = `editor-${this.editorCounter}`
    this.frameCounter += 1
    const sessionId = `session-${instanceId}-${this.frameCounter}`
    const { iframe, session } = this.createFrame(
      'editor',
      `editor-frame-${instanceId}`,
      `Exo Material editor frame ${normalized}`,
      'editor.html',
      'editor',
      sessionId,
    )
    session.instanceId = instanceId
    session.path = normalized
    this.editors.set(instanceId, {
      instanceId,
      path: normalized,
      sessionId,
      handshakeComplete: false,
      initialized: false,
      dirty: false,
      version: null,
      saveRequests: 0,
      lastSaveResult: null,
      pendingSaveId: null,
    })
    if (options.active !== false) {
      this.activeEditor = { pluginId: PLUGIN_ID, path: normalized, instanceId }
      this.broadcastEditorActive()
    }
    void iframe
    return instanceId
  }

  closeEditor(instanceId: string): boolean {
    const state = this.editors.get(instanceId)
    if (!state) return false
    const session = this.frameSession(state.sessionId)
    if (session) {
      this.sendToSession(session, buildEnvelope('shell/dispose', { reason: 'closed' }))
      session.iframe.remove()
      this.sessions.delete(state.sessionId)
    }
    this.editors.delete(instanceId)
    if (this.activeEditor?.instanceId === instanceId) {
      this.activeEditor = null
      this.broadcastEditorActive()
    }
    return true
  }

  showPanel(): void {
    if (this.panel.sessionId) {
      this.panel.visible = true
      const existing = this.frameSession(this.panel.sessionId)
      if (existing) existing.iframe.hidden = false
      return
    }
    this.frameCounter += 1
    const sessionId = `session-panel-${this.frameCounter}`
    const instanceId = 'panel-1'
    const { iframe, session } = this.createFrame(
      'panel',
      'panel-frame',
      'Exo Material panel frame',
      'panel.html',
      'view',
      sessionId,
    )
    session.instanceId = instanceId
    this.panel = {
      mounted: true,
      visible: true,
      sessionId,
      instanceId,
      mode: 'view',
      handshakeComplete: false,
      initialized: false,
      snapshotReceived: false,
      initializedActiveEditor: null,
    }
    iframe.hidden = false
  }

  hidePanel(): void {
    if (!this.panel.sessionId) return
    this.panel.visible = false
    const existing = this.frameSession(this.panel.sessionId)
    if (existing) existing.iframe.hidden = true
  }

  setActiveEditor(instanceId: string | null): ActiveEditor | null {
    if (instanceId === null) {
      this.activeEditor = null
      this.broadcastEditorActive()
      return null
    }
    const state = this.editors.get(instanceId)
    if (!state) throw new Error(`Unknown editor instance: ${instanceId}`)
    this.activeEditor = {
      pluginId: PLUGIN_ID,
      path: state.path,
      instanceId: state.instanceId,
    }
    this.broadcastEditorActive()
    return { ...this.activeEditor }
  }

  private broadcastEditorActive(): void {
    const payload: EditorActivePayload = this.activeEditor
      ? {
          pluginId: PLUGIN_ID,
          active: true,
          path: this.activeEditor.path,
          instanceId: this.activeEditor.instanceId,
        }
      : { pluginId: PLUGIN_ID, active: false }
    this.deliverShellEvent('editor/active', payload)
  }

  requestSave(instanceId: string): string {
    const state = this.editors.get(instanceId)
    if (!state) throw new Error(`Unknown editor instance: ${instanceId}`)
    if (state.pendingSaveId !== null) {
      throw new Error(`A save request is already pending for ${instanceId}.`)
    }
    const session = this.frameSession(state.sessionId)
    if (!session) throw new Error(`Editor frame is not connected for ${instanceId}.`)
    this.saveCounter += 1
    const saveId = `save-${this.saveCounter}`
    state.pendingSaveId = saveId
    state.saveRequests += 1
    this.sendToSession(session, buildEnvelope('shell/request-save', undefined, { id: saveId }))
    return saveId
  }

  failNextSave(code: ShellErrorCode = 'conflict', message?: string): void {
    this.saveFailures.push({
      code,
      message: message ?? `Simulated save failure (${code}).`,
    })
  }

  setTheme(theme: ThemeName): void {
    if (!THEMES.includes(theme)) throw new Error(`Unknown theme: ${String(theme)}`)
    this.theme = theme
    this.deliverShellEvent('theme/changed', { theme })
  }

  fileChanged(path: string, kind: FileChangeKind = 'changed', version?: string): void {
    const normalized = normalizeWorkspacePath(path)
    const payload = {
      path: normalized,
      kind,
      ...(version === undefined ? {} : { version }),
    }
    for (const session of this.sessions.values()) {
      if (session.kind !== 'editor') continue
      const state = session.instanceId ? this.editors.get(session.instanceId) : undefined
      if (!state || state.path !== normalized) continue
      this.sendToSession(session, buildEnvelope('shell/file-changed', payload))
    }
  }

  queueFileSelection(paths: string | string[]): void {
    this.workspace.queueFileSelection(paths)
  }

  readFile(path: string): WorkspaceFileSummary {
    return this.workspace.describeOne(path)
  }

  private currentSequence(topic: string): number {
    return this.eventSequence.get(topic) ?? 0
  }

  private nextSequence(topic: string): number {
    const next = this.currentSequence(topic) + 1
    this.eventSequence.set(topic, next)
    return next
  }

  private deliverShellEvent(topic: string, payload: unknown): void {
    const seq = this.nextSequence(topic)
    const event = { topic, seq, payload }
    for (const session of this.sessions.values()) {
      if (!session.subscriptions.has(topic)) continue
      this.sendToSession(session, buildEnvelope('shell/event', event))
    }
  }

  private handleEnvelope(session: FrameSession, envelope: Envelope): void {
    switch (envelope.type) {
      case 'plugin/ready':
        this.handlePluginReady(session, envelope)
        return
      case 'plugin/register':
        this.handleRegister(session, envelope)
        return
      case 'plugin/register-complete':
        this.handleRegisterComplete(session, envelope)
        return
      case 'plugin/request-file':
        this.handleRequestFile(session, envelope)
        return
      case 'plugin/write-file':
        this.handleWriteFile(session, envelope)
        return
      case 'plugin/mkdir':
        this.handleMkdir(session, envelope)
        return
      case 'plugin/stat':
        this.handleStat(session, envelope)
        return
      case 'plugin/request-files':
        this.handleRequestFiles(session, envelope)
        return
      case 'plugin/dirty':
        this.handleDirty(session, envelope)
        return
      case 'plugin/save-content':
        this.handleSaveContent(session, envelope)
        return
      case 'plugin/request-save':
        return
      case 'plugin/subscribe':
        this.handleSubscribe(session, envelope)
        return
      case 'plugin/unsubscribe':
        this.handleUnsubscribe(session, envelope)
        return
      case 'plugin/publish':
        this.handlePublish(session, envelope)
        return
      case 'plugin/request-panel':
        this.handleRequestPanel(session, envelope)
        return
      case 'plugin/open-file':
      case 'plugin/open-view':
        if (envelope.id) this.reply(session, 'shell/open-result', envelope.id, { ok: true })
        return
      case 'plugin/dispose-ack':
        return
      default:
        if (envelope.id) {
          this.sendShellError(
            session,
            envelope.id,
            'unsupported-message',
            `The E2E harness does not implement ${envelope.type}.`,
          )
        }
    }
  }

  private handlePluginReady(session: FrameSession, envelope: Envelope): void {
    const payload = isRecord(envelope.payload) ? envelope.payload : {}
    const requested =
      typeof payload.protocolVersion === 'string' ? payload.protocolVersion : '1'
    if (requested !== '1') {
      this.sendShellError(
        session,
        undefined,
        'unsupported-version',
        `The E2E harness speaks protocol version 1, not ${requested}.`,
      )
      return
    }
    if (session.handshakeComplete) return
    let init: ShellInit
    try {
      init = this.buildInit(session, requested)
    } catch (error) {
      const failure =
        error instanceof ShellRequestError
          ? error
          : new ShellRequestError(
              'internal',
              error instanceof Error ? error.message : String(error),
            )
      this.sendShellError(session, undefined, failure.code, failure.message)
      return
    }
    session.handshakeComplete = true
    if (session.kind === 'editor' && session.instanceId) {
      const state = this.editors.get(session.instanceId)
      if (state) {
        state.handshakeComplete = true
        state.initialized = true
        const file = (init as EditorInit).file
        state.version = file.version
      }
    }
    if (session.kind === 'panel') {
      this.panel.handshakeComplete = true
      this.panel.initialized = true
      this.panel.initializedActiveEditor = cloneActiveEditor(this.activeEditor)
    }
    this.sendToSession(session, buildEnvelope('shell/init', init))
  }

  private baseInit(session: FrameSession, protocolVersion: string) {
    return {
      protocolVersion,
      sessionId: session.sessionId,
      plugin: { id: PLUGIN_ID, version: PLUGIN_VERSION },
      shell: { version: SHELL_VERSION, origin: this.options.harnessOrigin },
      workspace: { name: WORKSPACE_NAME },
      theme: this.theme,
      permissions: [...PERMISSIONS],
      locale: 'en',
      settings: {},
    }
  }

  private buildInit(session: FrameSession, protocolVersion: string): ShellInit {
    const base = this.baseInit(session, protocolVersion)
    if (session.kind === 'register') {
      const init: RegistrationInit = {
        ...base,
        mode: 'register',
        capabilities: { ...REGISTRATION_CAPABILITIES },
      }
      return init
    }
    if (session.kind === 'editor') {
      const instanceId = session.instanceId
      const path = session.path
      if (!instanceId || !path) {
        throw new ShellRequestError('internal', 'Editor frame is missing its session binding.')
      }
      const init: EditorInit = {
        ...base,
        mode: 'editor',
        file: this.workspace.fileMetadata(path),
        editor: { instanceId },
        capabilities: { ...CAPABILITIES },
        limits: { maxFileSize: MAX_LIMIT_BYTES, maxRequestBytes: MAX_LIMIT_BYTES },
      }
      return init
    }
    const init: ViewInit = {
      ...base,
      mode: 'view',
      view: {
        kind: 'panel',
        id: 'material-sidebar',
        title: 'Material',
        instanceId: this.panel.instanceId ?? 'panel-1',
        location: 'secondary',
      },
      activeContentView: null,
      activeEditor: cloneActiveEditor(this.activeEditor),
      capabilities: { ...CAPABILITIES },
      limits: { maxFileSize: MAX_LIMIT_BYTES, maxRequestBytes: MAX_LIMIT_BYTES },
    }
    return init
  }

  private handleRegister(session: FrameSession, envelope: Envelope): void {
    if (session.kind !== 'register' || !isRecord(envelope.payload)) return
    const payload = envelope.payload
    if (Array.isArray(payload.fileEditors)) {
      for (const item of payload.fileEditors) {
        if (!isRecord(item) || typeof item.glob !== 'string' || typeof item.entry !== 'string') {
          continue
        }
        this.registration.fileEditors.push({
          glob: item.glob,
          entry: item.entry,
          ...(typeof item.label === 'string' ? { label: item.label } : {}),
        })
      }
    }
    for (const key of ['panels', 'contentViews', 'commands', 'newFiles'] as const) {
      const values = payload[key]
      if (!Array.isArray(values)) continue
      for (const value of values) {
        if (typeof value === 'string') this.registration[key].push(value)
      }
    }
  }

  private handleRegisterComplete(session: FrameSession, envelope: Envelope): void {
    if (session.kind !== 'register') return
    const ack: RegistrationAck = {
      accepted: this.registration.fileEditors.map((item) => item.glob),
      acceptedPanels: [...this.registration.panels],
      acceptedContentViews: [...this.registration.contentViews],
      acceptedCommands: [...this.registration.commands],
      acceptedNewFiles: [...this.registration.newFiles],
      rejected: [],
    }
    this.registration.completed = true
    this.registration.ack = ack
    if (envelope.id) {
      this.reply(session, 'shell/register-ack', envelope.id, ack)
    } else {
      this.sendToSession(session, buildEnvelope('shell/register-ack', ack))
    }
  }

  private handleRequestFile(session: FrameSession, envelope: Envelope): void {
    if (!envelope.id) return
    try {
      if (!isRecord(envelope.payload) || typeof envelope.payload.path !== 'string') {
        throw new ShellRequestError('protocol-violation', 'A workspace path is required.')
      }
      const encoding = envelope.payload.encoding === 'binary' ? 'binary' : 'utf8'
      const content = this.workspace.readFile(envelope.payload.path, encoding)
      this.reply(session, 'shell/file-content', envelope.id, content)
    } catch (error) {
      this.replyWorkspaceError(session, envelope.id, error)
    }
  }

  private handleWriteFile(session: FrameSession, envelope: Envelope): void {
    if (!envelope.id) return
    try {
      if (!isRecord(envelope.payload) || typeof envelope.payload.path !== 'string') {
        throw new ShellRequestError('protocol-violation', 'A workspace path is required.')
      }
      const payload = envelope.payload
      let content: { text: string } | { bytes: ArrayBuffer | ArrayBufferView }
      if (typeof payload.text === 'string') {
        content = { text: payload.text }
      } else if (payload.bytes instanceof ArrayBuffer) {
        content = { bytes: payload.bytes }
      } else if (ArrayBuffer.isView(payload.bytes)) {
        content = { bytes: payload.bytes }
      } else {
        throw new ShellRequestError(
          'protocol-violation',
          'Workspace write content must be text or bytes.',
        )
      }
      const result = this.workspace.writeFile(payload.path, content, {
        create: typeof payload.create === 'boolean' ? payload.create : undefined,
        replace: typeof payload.replace === 'boolean' ? payload.replace : undefined,
        expectedVersion:
          typeof payload.expectedVersion === 'string' ? payload.expectedVersion : undefined,
      })
      this.reply(session, 'shell/write-result', envelope.id, result)
    } catch (error) {
      this.replyWorkspaceError(session, envelope.id, error)
    }
  }

  private handleMkdir(session: FrameSession, envelope: Envelope): void {
    if (!envelope.id) return
    try {
      if (!isRecord(envelope.payload) || typeof envelope.payload.path !== 'string') {
        throw new ShellRequestError('protocol-violation', 'A workspace path is required.')
      }
      const result = this.workspace.mkdir(envelope.payload.path, {
        recursive: envelope.payload.recursive === true,
      })
      this.reply(session, 'shell/mkdir-result', envelope.id, result)
    } catch (error) {
      this.replyWorkspaceError(session, envelope.id, error)
    }
  }

  private handleStat(session: FrameSession, envelope: Envelope): void {
    if (!envelope.id) return
    try {
      if (!isRecord(envelope.payload) || typeof envelope.payload.path !== 'string') {
        throw new ShellRequestError('protocol-violation', 'A workspace path is required.')
      }
      const result = this.workspace.stat(envelope.payload.path)
      this.reply(session, 'shell/stat-result', envelope.id, result)
    } catch (error) {
      this.replyWorkspaceError(session, envelope.id, error)
    }
  }

  private handleRequestFiles(session: FrameSession, envelope: Envelope): void {
    if (!envelope.id) return
    const multiple = isRecord(envelope.payload) && envelope.payload.multiple === true
    const paths = this.workspace.nextFileSelection(multiple)
    this.reply(session, 'shell/files-selected', envelope.id, { paths })
  }

  private replyWorkspaceError(
    session: FrameSession,
    replyTo: string | undefined,
    error: unknown,
  ): void {
    if (error instanceof ShellRequestError) {
      this.sendShellError(session, replyTo, error.code, error.message)
      return
    }
    this.sendShellError(
      session,
      replyTo,
      'internal',
      error instanceof Error ? error.message : String(error),
    )
  }

  private handleDirty(session: FrameSession, envelope: Envelope): void {
    if (session.kind !== 'editor' || !session.instanceId) return
    const state = this.editors.get(session.instanceId)
    if (!state || !isRecord(envelope.payload) || typeof envelope.payload.dirty !== 'boolean') return
    state.dirty = envelope.payload.dirty
  }

  private handleSaveContent(session: FrameSession, envelope: Envelope): void {
    if (session.kind !== 'editor' || !session.instanceId) return
    const state = this.editors.get(session.instanceId)
    if (!state || state.pendingSaveId === null) return
    if (envelope.replyTo !== state.pendingSaveId) return
    const saveId = state.pendingSaveId

    const failure = this.saveFailures.shift()
    if (failure) {
      this.finishSave(state, session, saveId, {
        ok: false,
        code: failure.code,
        message: failure.message,
      })
      return
    }

    const content = parseSaveContent(envelope.payload)
    if (!content) {
      this.finishSave(state, session, saveId, {
        ok: false,
        code: 'protocol-violation',
        message: 'Invalid save content from the editor frame.',
      })
      return
    }
    try {
      const result = this.workspace.writeFile(state.path, content)
      state.version = result.version
      this.finishSave(state, session, saveId, { ok: true, version: result.version })
    } catch (error) {
      if (error instanceof ShellRequestError) {
        this.finishSave(state, session, saveId, {
          ok: false,
          code: error.code,
          message: error.message,
        })
      } else {
        this.finishSave(state, session, saveId, {
          ok: false,
          code: 'internal',
          message: error instanceof Error ? error.message : String(error),
        })
      }
    }
  }

  private finishSave(
    state: EditorState,
    session: FrameSession,
    saveId: string,
    result: SaveResult,
  ): void {
    state.pendingSaveId = null
    state.lastSaveResult = result
    this.sendToSession(session, buildEnvelope('shell/save-result', result, { replyTo: saveId }))
  }

  private handleSubscribe(session: FrameSession, envelope: Envelope): void {
    if (!envelope.id) return
    const topic = isRecord(envelope.payload) ? envelope.payload.topic : undefined
    if (typeof topic !== 'string') {
      this.sendShellError(session, envelope.id, 'protocol-violation', 'A subscription topic is required.')
      return
    }
    if (!isEventTopic(topic) && !isLocalEventTopic(topic)) {
      this.reply(session, 'shell/subscribed', envelope.id, { topic, code: 'unsupported-topic' })
      return
    }
    session.subscriptions.add(topic)
    this.reply(session, 'shell/subscribed', envelope.id, {
      topic,
      seq: this.currentSequence(topic),
    })
  }

  private handleUnsubscribe(session: FrameSession, envelope: Envelope): void {
    const topic = isRecord(envelope.payload) ? envelope.payload.topic : undefined
    if (typeof topic === 'string') session.subscriptions.delete(topic)
  }

  private handlePublish(session: FrameSession, envelope: Envelope): void {
    if (!envelope.id) return
    const payload = isRecord(envelope.payload) ? envelope.payload : {}
    const topic = payload.topic
    if (typeof topic !== 'string' || !isLocalEventTopic(topic)) {
      this.sendShellError(
        session,
        envelope.id,
        'unsupported-topic',
        'A local topic must be local/<name>.',
      )
      return
    }
    const seq = this.nextSequence(topic)
    this.reply(session, 'shell/published', envelope.id, { topic, seq })
    const event = {
      topic,
      seq,
      payload: payload.payload,
      from: session.sessionId,
    }
    const recipients: FrameKind[] = []
    for (const target of this.sessions.values()) {
      if (target === session) continue
      if (!target.subscriptions.has(topic)) continue
      this.sendToSession(target, buildEnvelope('shell/event', event))
      recipients.push(target.kind)
      if (topic === 'local/material-state' && target.kind === 'panel') {
        this.panel.snapshotReceived = true
      }
    }
    this.publishedLog.push({
      topic,
      seq,
      from: session.sessionId,
      fromKind: session.kind,
      recipients,
    })
    if (this.publishedLog.length > 200) this.publishedLog.shift()
  }

  private handleRequestPanel(session: FrameSession, envelope: Envelope): void {
    if (!envelope.id) return
    const payload = isRecord(envelope.payload) ? envelope.payload : {}
    const panelId = typeof payload.panel === 'string' ? payload.panel : 'material-sidebar'
    const action =
      payload.action === 'hide' || payload.action === 'toggle' || payload.action === 'show'
        ? payload.action
        : 'show'
    let open: boolean
    if (action === 'show') {
      this.showPanel()
      open = true
    } else if (action === 'hide') {
      this.hidePanel()
      open = false
    } else if (this.panel.mounted && this.panel.visible) {
      this.hidePanel()
      open = false
    } else {
      this.showPanel()
      open = true
    }
    const result: PanelResult = { panel: panelId, open }
    this.reply(session, 'shell/panel-result', envelope.id, result)
  }

  getState(): HarnessState {
    const panelSession = this.panel.sessionId
      ? this.frameSession(this.panel.sessionId)
      : undefined
    const editors: SerializedEditorState[] = [...this.editors.values()].map((state) => {
      const session = this.frameSession(state.sessionId)
      return {
        instanceId: state.instanceId,
        path: state.path,
        sessionId: state.sessionId,
        handshakeComplete: state.handshakeComplete,
        initialized: state.initialized,
        dirty: state.dirty,
        version: state.version,
        active: this.activeEditor?.instanceId === state.instanceId,
        subscriptions: session ? [...session.subscriptions].sort() : [],
        saveRequests: state.saveRequests,
        lastSaveResult: state.lastSaveResult,
      }
    })
    return {
      harnessOrigin: this.options.harnessOrigin,
      pluginOrigin: this.options.pluginOrigin,
      theme: this.theme,
      workspace: {
        name: WORKSPACE_NAME,
        files: this.workspace.describe(),
        directories: this.workspace.describeDirectories(),
      },
      registrations: {
        fileEditors: this.registration.fileEditors.map((item) => ({ ...item })),
        panels: [...this.registration.panels],
        contentViews: [...this.registration.contentViews],
        commands: [...this.registration.commands],
        newFiles: [...this.registration.newFiles],
        completed: this.registration.completed,
        ack: this.registration.ack ? { ...this.registration.ack } : null,
      },
      editors,
      activeEditor: cloneActiveEditor(this.activeEditor),
      panel: {
        mounted: this.panel.mounted,
        visible: this.panel.visible,
        sessionId: this.panel.sessionId,
        instanceId: this.panel.instanceId,
        mode: this.panel.mode,
        handshakeComplete: this.panel.handshakeComplete,
        initialized: this.panel.initialized,
        snapshotReceived: this.panel.snapshotReceived,
        initializedActiveEditor: cloneActiveEditor(this.panel.initializedActiveEditor),
        subscriptions: panelSession ? [...panelSession.subscriptions].sort() : [],
      },
      published: this.publishedLog.map((entry) => ({
        ...entry,
        recipients: [...entry.recipients],
      })),
      protocolLog: this.protocolLog.map((entry) => ({ ...entry })),
    }
  }
}
