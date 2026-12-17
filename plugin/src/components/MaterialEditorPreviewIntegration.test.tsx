// @vitest-environment jsdom
import type {
  DisposeReason,
  FileChangedPayload,
  SaveContent,
  SaveResult,
  ShellErrorPayload,
} from '@exo/plugin-sdk'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { serializeProject } from '../graph/project'
import type { MaterialProject } from '../graph/types'
import { MaterialEditorSession, type SessionBridge } from '../session'
import { PREVIEW_SIZE } from '../webgpu/graphPlan'
import { NODE_PREVIEW_SIZE } from '../webgpu/nodePreviewPlan'
import type { PreviewWorkspaceReader } from '../webgpu/workspaceSources'
import { MaterialEditorApp } from './MaterialEditorApp'

const mocks = vi.hoisted(() => ({
  renderNodePreview: vi.fn(),
  dispose: vi.fn(),
}))

vi.mock('../webgpu/nodePreviewRenderer', () => ({
  NodePreviewRenderer: class {
    renderNodePreview = mocks.renderNodePreview
    dispose = mocks.dispose
  },
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

beforeEach(() => {
  mocks.renderNodePreview.mockReset()
  mocks.dispose.mockReset()
  mocks.renderNodePreview.mockImplementation(async () => ({
    ok: true,
    image: {
      width: NODE_PREVIEW_SIZE,
      height: NODE_PREVIEW_SIZE,
      pixels: new Uint8ClampedArray(NODE_PREVIEW_SIZE * NODE_PREVIEW_SIZE * 4),
    },
  }))
  vi.stubGlobal('IntersectionObserver', undefined)
})

class FakeBridge implements SessionBridge {
  readonly file = { path: '/materials/preview.material.json', version: 'v1' }
  version = 'v1'
  readonly readFile = vi.fn(
    async (path: string, encoding: 'utf8' | 'binary' = 'utf8') => {
      if (path !== this.file.path) throw new Error(`Workspace file not found: ${path}`)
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

  constructor(public text: string) {}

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
}

function makeProject(): MaterialProject {
  return {
    schemaVersion: 1,
    nodes: [
      {
        id: 'noise',
        type: 'noise',
        x: 20,
        y: 20,
        params: { scale: 8, octaves: 4, seed: 0 },
      },
      {
        id: 'out',
        type: 'material-output',
        x: 320,
        y: 20,
        params: {},
      },
    ],
    connections: [],
    exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
  }
}

describe('MaterialEditorApp node preview integration', () => {
  it('renders node previews with a workspace reader without dirtying or serializing preview data', async () => {
    const initial = serializeProject(makeProject())
    const bridge = new FakeBridge(initial)
    const session = new MaterialEditorSession(bridge)
    await session.start()
    const view = render(<MaterialEditorApp session={session} />)

    await waitFor(() => expect(mocks.renderNodePreview).toHaveBeenCalled(), { timeout: 2000 })
    const [projectArg, nodeId, workspace] = mocks.renderNodePreview.mock.calls[0]
    expect(nodeId).toBe('noise')
    expect((projectArg as MaterialProject).schemaVersion).toBe(1)
    const reader = workspace as PreviewWorkspaceReader
    await reader.readText('/materials/preview.material.json')
    expect(bridge.readFile).toHaveBeenCalledWith('/materials/preview.material.json', 'utf8')

    const canvas = await waitFor(() =>
      screen.getByRole('img', { name: 'Preview for Noise noise' }),
    )
    expect(canvas.getAttribute('width')).toBe(String(NODE_PREVIEW_SIZE))
    expect(canvas.getAttribute('height')).toBe(String(NODE_PREVIEW_SIZE))
    expect(NODE_PREVIEW_SIZE).toBe(128)
    expect(PREVIEW_SIZE).toBe(256)

    expect(screen.queryByRole('alert')).toBeNull()
    expect(session.getState().dirty).toBe(false)
    expect(session.getState().content).toBe(initial)
    const save = await bridge.emitSaveRequest()
    expect('text' in save && save.text).toBe(initial)
    const saved = JSON.parse(initial) as Record<string, unknown>
    expect(saved.schemaVersion).toBe(1)
    expect(Object.keys(saved).sort()).toEqual([
      'connections',
      'exportSettings',
      'nodes',
      'schemaVersion',
    ])
    expect(initial).not.toContain('preview')

    view.unmount()
    expect(mocks.dispose).toHaveBeenCalledTimes(1)
  })
})
