import type {
  DisposeReason,
  FileChangedPayload,
  SaveContent,
  SaveResult,
  ShellErrorPayload,
} from '@exo/plugin-sdk'
import { describe, expect, it, vi } from 'vitest'
import {
  MaterialEditorSession,
  type SessionBridge,
  type SessionState,
} from './session'

const PROJECT = '/materials/rock.material.json'
const INITIAL = '{"schemaVersion":1,"nodes":[]}'

class FakeBridge implements SessionBridge {
  readonly file = { path: PROJECT, version: 'v1' }
  text = INITIAL
  version = 'v1'
  capabilities = { workspaceFiles: true }
  requestFiles?: SessionBridge['requestFiles']
  mkdir = vi.fn(async (path: string) => ({ path }))
  writeFile = vi.fn(async (path: string) => ({ path, version: 'v2' }))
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
  private saveHandlers: Array<
    (request: { id: string }) => SaveContent | Promise<SaveContent>
  > = []
  private saveResultListeners: Array<(result: SaveResult) => void> = []
  private fileChangedListeners: Array<(change: FileChangedPayload) => void> = []
  private disposeListeners: Array<(reason: DisposeReason) => void> = []
  private errorListeners: Array<(error: ShellErrorPayload) => void> = []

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

async function startedSession(): Promise<{ bridge: FakeBridge; session: MaterialEditorSession }> {
  const bridge = new FakeBridge()
  const session = new MaterialEditorSession(bridge)
  await session.start()
  return { bridge, session }
}

function state(session: MaterialEditorSession): SessionState {
  return session.getState()
}

describe('MaterialEditorSession', () => {
  it('loads the project content and starts clean', async () => {
    const { bridge, session } = await startedSession()
    expect(state(session)).toMatchObject({
      path: PROJECT,
      version: 'v1',
      content: INITIAL,
      dirty: false,
      status: 'ready',
    })
    expect(bridge.readFile).toHaveBeenCalledWith(PROJECT, 'utf8')
    expect(bridge.setDirty).toHaveBeenCalledWith(false)
  })

  it('reports dirty while edited and clean when reverted', async () => {
    const { bridge, session } = await startedSession()
    session.setContent('{"nodes":[1]}')
    expect(state(session).dirty).toBe(true)
    expect(bridge.setDirty).toHaveBeenLastCalledWith(true)

    session.setContent(INITIAL)
    expect(state(session).dirty).toBe(false)
    expect(bridge.setDirty).toHaveBeenLastCalledWith(false)
  })

  it('sends the current buffer on save and clears dirty after a successful save', async () => {
    const { bridge, session } = await startedSession()
    const edited = '{"nodes":[1]}'
    session.setContent(edited)
    expect(await bridge.emitSaveRequest()).toEqual({ text: edited })

    bridge.emitSaveResult({ ok: true, version: 'v2' })
    expect(state(session)).toMatchObject({ dirty: false, version: 'v2', error: null })
    expect(bridge.setDirty).toHaveBeenLastCalledWith(false)
  })

  it('stays dirty when the buffer changes while a save is in flight', async () => {
    const { bridge, session } = await startedSession()
    session.setContent('{"nodes":[1]}')
    await bridge.emitSaveRequest()
    session.setContent('{"nodes":[2]}')

    bridge.emitSaveResult({ ok: true, version: 'v2' })
    expect(state(session)).toMatchObject({
      content: '{"nodes":[2]}',
      dirty: true,
      version: 'v2',
    })
    expect(bridge.setDirty).toHaveBeenLastCalledWith(true)

    await bridge.emitSaveRequest()
    bridge.emitSaveResult({ ok: true, version: 'v3' })
    expect(state(session).dirty).toBe(false)
  })

  it('keeps the buffer and dirty state when a save conflicts', async () => {
    const { bridge, session } = await startedSession()
    session.setContent('{"nodes":[1]}')
    await bridge.emitSaveRequest()
    bridge.emitSaveResult({ ok: false, code: 'conflict', message: 'File changed on disk' })

    expect(state(session)).toMatchObject({
      content: '{"nodes":[1]}',
      dirty: true,
    })
    expect(state(session).error).toContain('conflict')
    expect(state(session).error).toContain('File changed on disk')
    expect(bridge.setDirty).toHaveBeenLastCalledWith(true)
  })

  it('reloads cleanly when the file changes on disk', async () => {
    const { bridge, session } = await startedSession()
    bridge.text = '{"nodes":[3]}'
    bridge.version = 'v2'
    bridge.emitFileChanged({ path: PROJECT, kind: 'changed', version: 'v2' })

    await vi.waitFor(() => expect(state(session).version).toBe('v2'))
    expect(state(session)).toMatchObject({
      content: '{"nodes":[3]}',
      dirty: false,
      notice: 'Reloaded from disk.',
    })
    expect(bridge.readFile).toHaveBeenCalledTimes(2)
  })

  it('never silently replaces a dirty buffer on an external change', async () => {
    const { bridge, session } = await startedSession()
    session.setContent('{"nodes":[99]}')
    bridge.text = '{"nodes":[3]}'
    bridge.version = 'v2'
    bridge.emitFileChanged({ path: PROJECT, kind: 'changed', version: 'v2' })
    await Promise.resolve()

    expect(bridge.readFile).toHaveBeenCalledTimes(1)
    expect(state(session)).toMatchObject({
      content: '{"nodes":[99]}',
      dirty: true,
    })
    expect(state(session).notice).toMatch(/changed on disk/i)
  })

  it('keeps the buffer when the file is deleted on disk', async () => {
    const { bridge, session } = await startedSession()
    bridge.emitFileChanged({ path: PROJECT, kind: 'deleted' })

    expect(bridge.readFile).toHaveBeenCalledTimes(1)
    expect(state(session)).toMatchObject({ content: INITIAL })
    expect(state(session).notice).toMatch(/deleted/i)
  })

  it('surfaces shell errors and stops listening after dispose', async () => {
    const { bridge, session } = await startedSession()
    bridge.emitError({ code: 'internal', message: 'oops' })
    expect(state(session).error).toBe('Shell error (internal): oops')

    bridge.emitDispose('closed')
    expect(state(session).status).toBe('disposed')
    const disposedState = state(session)
    bridge.emitError({ code: 'internal', message: 'late' })
    expect(state(session)).toBe(disposedState)
  })

  it('reports a load failure as an error state', async () => {
    const bridge = new FakeBridge()
    ;(bridge.readFile as unknown as { mockRejectedValueOnce(error: Error): void }).mockRejectedValueOnce(
      new Error('not found'),
    )
    const session = new MaterialEditorSession(bridge)
    await session.start()
    expect(state(session).status).toBe('error')
    expect(state(session).error).toContain('not found')
  })

  it('forwards workspace text and binary reads', async () => {
    const { bridge, session } = await startedSession()
    bridge.text = 'hello image bytes'
    expect(await session.readTextFile('/PolyHaven/rock_face_03/metadata.json')).toEqual({
      path: '/PolyHaven/rock_face_03/metadata.json',
      version: 'v1',
      text: 'hello image bytes',
    })
    expect(bridge.readFile).toHaveBeenLastCalledWith(
      '/PolyHaven/rock_face_03/metadata.json',
      'utf8',
    )
    const binary = await session.readBinaryFile('/PolyHaven/rock_face_03/diff.jpg')
    expect(binary.path).toBe('/PolyHaven/rock_face_03/diff.jpg')
    expect(new TextDecoder().decode(binary.bytes)).toBe('hello image bytes')
    expect(bridge.readFile).toHaveBeenLastCalledWith('/PolyHaven/rock_face_03/diff.jpg', 'binary')
  })

  it('picks a material folder through the bridge file picker and text reader', async () => {
    const { bridge, session } = await startedSession()
    bridge.requestFiles = vi.fn(async () => ['/PolyHaven/rock_face_03/metadata.json'])
    bridge.text = JSON.stringify({
      selection: { maps: [{ key: 'Diffuse', file: 'rock_face_03_diff_2k.jpg' }] },
    })

    const result = await session.pickMaterialFolder()

    expect(result).toEqual({ status: 'selected', folder: '/PolyHaven/rock_face_03' })
    expect(bridge.requestFiles).toHaveBeenCalledWith({ multiple: false })
    expect(bridge.readFile).toHaveBeenLastCalledWith(
      '/PolyHaven/rock_face_03/metadata.json',
      'utf8',
    )
  })

  it('returns cancelled when the material picker is dismissed', async () => {
    const { bridge, session } = await startedSession()
    bridge.requestFiles = vi.fn(async () => [])

    expect(await session.pickMaterialFolder()).toEqual({ status: 'cancelled' })
    expect(bridge.readFile).toHaveBeenCalledTimes(1)
  })

  it('reports an actionable error when the bridge has no file picker', async () => {
    const { session } = await startedSession()
    const before = state(session)

    const result = await session.pickMaterialFolder()

    expect(result.status).toBe('error')
    if (result.status !== 'error') return
    expect(result.error).toMatch(/not available/i)
    expect(result.error).toMatch(/manually/i)
    expect(state(session)).toBe(before)
  })

  it('preserves session state when the bridge picker rejects', async () => {
    const { bridge, session } = await startedSession()
    session.setContent('{"nodes":[1]}')
    bridge.requestFiles = vi.fn(async () => {
      throw Object.assign(new Error('denied'), { code: 'permission-denied' })
    })
    const before = state(session)

    const result = await session.pickMaterialFolder()

    expect(result.status).toBe('error')
    if (result.status !== 'error') return
    expect(result.error).toMatch(/permission/i)
    expect(result.error).toMatch(/manually/i)
    expect(state(session)).toBe(before)
    expect(state(session)).toMatchObject({ content: '{"nodes":[1]}', dirty: true })
  })

  it('creates workspace directories and writes exported bytes', async () => {
    const { bridge, session } = await startedSession()
    await session.ensureWorkspaceDirectory('/materials/rock')
    expect(bridge.mkdir).toHaveBeenCalledWith('/materials/rock', { recursive: true })
    const bytes = new Uint8Array([1, 2, 3, 4])
    expect(await session.writeWorkspaceFile('/materials/rock/rock_diff_2k.png', bytes)).toEqual({
      path: '/materials/rock/rock_diff_2k.png',
      version: 'v2',
    })
    expect(bridge.writeFile).toHaveBeenCalledWith('/materials/rock/rock_diff_2k.png', bytes)
  })

  it('rejects workspace writes when the shell lacks workspace file support', async () => {
    const { bridge, session } = await startedSession()
    bridge.capabilities.workspaceFiles = false
    await expect(session.ensureWorkspaceDirectory('/materials/rock')).rejects.toThrow(
      /does not support workspace file operations/,
    )
    await expect(
      session.writeWorkspaceFile('/materials/rock/rock_diff_2k.png', new Uint8Array([1])),
    ).rejects.toThrow(/does not support workspace file operations/)
  })
})
