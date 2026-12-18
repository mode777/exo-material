import { getNodeDefinition, isPreviewableDefinition } from '../graph/catalog'
import type { MaterialProject } from '../graph/types'
import { NODE_PREVIEW_SIZE } from './nodePreviewPlan'
import type { NodePreviewImage, NodePreviewRenderResult, NodePreviewEngine } from './nodePreviewRenderer'
import { nodePreviewKey } from './nodePreviewKey'
import type { PreviewWorkspaceReader } from './workspaceSources'

export type NodePreviewStatus = 'pending' | 'ready' | 'unavailable'

export interface NodePreviewState {
  status: NodePreviewStatus
  image?: NodePreviewImage | null
}

export type DebounceScheduler = (callback: () => void, delayMs: number) => () => void

export interface NodePreviewControllerOptions {
  engine: NodePreviewEngine
  workspace?: PreviewWorkspaceReader | null
  resolution?: number
  debounceMs?: number
  debounce?: DebounceScheduler
}

interface PreviewEntry {
  key: string | null
  status: NodePreviewStatus
  image: NodePreviewImage | null
}

const DEFAULT_DEBOUNCE_MS = 150

const defaultDebounce: DebounceScheduler = (callback, delayMs) => {
  const timer = setTimeout(callback, delayMs)
  return () => clearTimeout(timer)
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export class NodePreviewController {
  private readonly engine: NodePreviewEngine
  private readonly workspace: PreviewWorkspaceReader | null
  private readonly resolution: number
  private readonly debounceMs: number
  private readonly debounce: DebounceScheduler
  private readonly entries = new Map<string, PreviewEntry>()
  private readonly listeners = new Set<() => void>()
  private project: MaterialProject | null = null
  private visible: Set<string> | null = null
  private collapsed = new Set<string>()
  private dragging = false
  private disposed = false
  private queue: string[] = []
  private readonly queued = new Set<string>()
  private running = false
  private inFlight: { nodeId: string; key: string } | null = null
  private cancelDebounce: (() => void) | null = null

  constructor(options: NodePreviewControllerOptions) {
    this.engine = options.engine
    this.workspace = options.workspace ?? null
    this.resolution = options.resolution ?? NODE_PREVIEW_SIZE
    this.debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS
    this.debounce = options.debounce ?? defaultDebounce
  }

  setProject(project: MaterialProject): void {
    if (this.disposed) return
    this.project = project
    let changed = false
    const previewableIds = new Set<string>()
    for (const node of project.nodes) {
      const definition = getNodeDefinition(node.type)
      if (!definition || !isPreviewableDefinition(definition)) continue
      previewableIds.add(node.id)
      const key = nodePreviewKey(project, node.id, this.resolution)
      if (!key) continue
      const existing = this.entries.get(node.id)
      if (!existing || existing.key !== key) {
        this.entries.set(node.id, { key, status: 'pending', image: null })
        changed = true
      }
    }
    for (const nodeId of [...this.entries.keys()]) {
      if (!previewableIds.has(nodeId)) {
        this.entries.delete(nodeId)
        this.removeFromQueue(nodeId)
        changed = true
      }
    }
    this.enqueueVisiblePending()
    if (changed) this.notify()
    this.scheduleFlush()
  }

  setVisibleNodes(nodeIds: Iterable<string> | null): void {
    if (this.disposed) return
    this.visible = nodeIds === null ? null : new Set(nodeIds)
    this.enqueueVisiblePending()
    this.scheduleFlush()
  }

  setNodeVisible(nodeId: string, visible: boolean): void {
    if (this.disposed) return
    if (this.visible === null) {
      if (visible) return
      this.visible = new Set(this.previewableNodeIds())
    }
    if (visible) this.visible.add(nodeId)
    else this.visible.delete(nodeId)
    if (visible) {
      this.enqueueVisiblePending()
      this.scheduleFlush()
    }
  }

  setCollapsedNodes(nodeIds: Iterable<string>): void {
    if (this.disposed) return
    const next = new Set(nodeIds)
    let changed = next.size !== this.collapsed.size
    if (!changed) {
      for (const nodeId of next) {
        if (!this.collapsed.has(nodeId)) {
          changed = true
          break
        }
      }
    }
    if (!changed) return
    for (const nodeId of next) {
      if (!this.collapsed.has(nodeId)) this.removeFromQueue(nodeId)
    }
    this.collapsed = next
    this.enqueueVisiblePending()
    this.scheduleFlush()
  }

  setDragging(dragging: boolean): void {
    if (this.disposed || this.dragging === dragging) return
    this.dragging = dragging
    if (dragging) {
      this.cancelScheduled()
    } else {
      this.enqueueVisiblePending()
      this.scheduleFlush()
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getState(nodeId: string): NodePreviewState {
    const entry = this.entries.get(nodeId)
    if (!entry) return { status: 'pending', image: null }
    if (entry.status === 'ready' && entry.image) {
      return { status: 'ready', image: entry.image }
    }
    return { status: entry.status === 'unavailable' ? 'unavailable' : 'pending', image: null }
  }

  getStates(): ReadonlyMap<string, NodePreviewState> {
    const states = new Map<string, NodePreviewState>()
    for (const nodeId of this.entries.keys()) states.set(nodeId, this.getState(nodeId))
    return states
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.cancelScheduled()
    this.queue = []
    this.queued.clear()
    this.inFlight = null
    this.listeners.clear()
    this.engine.dispose()
  }

  private previewableNodeIds(): string[] {
    if (!this.project) return []
    return this.project.nodes.flatMap((node) => {
      const definition = getNodeDefinition(node.type)
      return definition && isPreviewableDefinition(definition) ? [node.id] : []
    })
  }

  private isVisible(nodeId: string): boolean {
    if (this.collapsed.has(nodeId)) return false
    return this.visible === null || this.visible.has(nodeId)
  }

  private enqueueVisiblePending(): void {
    if (!this.project) return
    for (const node of this.project.nodes) {
      const entry = this.entries.get(node.id)
      if (!entry || entry.status !== 'pending' || !entry.key) continue
      if (!this.isVisible(node.id)) continue
      if (this.inFlight?.nodeId === node.id && this.inFlight.key === entry.key) continue
      this.enqueue(node.id)
    }
  }

  private enqueue(nodeId: string): void {
    if (this.queued.has(nodeId)) return
    this.queued.add(nodeId)
    this.queue.push(nodeId)
  }

  private removeFromQueue(nodeId: string): void {
    if (!this.queued.has(nodeId)) return
    this.queued.delete(nodeId)
    this.queue = this.queue.filter((id) => id !== nodeId)
  }

  private scheduleFlush(): void {
    if (this.disposed || this.dragging) return
    this.cancelScheduled()
    this.cancelDebounce = this.debounce(() => {
      this.cancelDebounce = null
      void this.pump()
    }, this.debounceMs)
  }

  private cancelScheduled(): void {
    this.cancelDebounce?.()
    this.cancelDebounce = null
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener()
  }

  private async pump(): Promise<void> {
    if (this.running || this.disposed || this.dragging) return
    this.running = true
    try {
      while (!this.disposed && !this.dragging) {
        const nodeId = this.queue.shift()
        if (nodeId === undefined) break
        this.queued.delete(nodeId)
        const project = this.project
        if (!project) continue
        const node = project.nodes.find((candidate) => candidate.id === nodeId)
        if (!node) continue
        const definition = getNodeDefinition(node.type)
        if (!definition || !isPreviewableDefinition(definition)) continue
        if (!this.isVisible(nodeId)) continue
        const key = nodePreviewKey(project, nodeId, this.resolution)
        if (!key) continue
        const entry = this.entries.get(nodeId)
        if (!entry || entry.key !== key || entry.status !== 'pending') continue
        if (this.dragging) break
        this.inFlight = { nodeId, key }
        let result: NodePreviewRenderResult
        try {
          result = await this.engine.renderNodePreview(project, nodeId, this.workspace)
        } catch (error) {
          result = { ok: false, error: messageOf(error) }
        }
        this.inFlight = null
        if (this.disposed) return
        const currentEntry = this.entries.get(nodeId)
        const currentProject = this.project
        const currentNode = currentProject?.nodes.find((candidate) => candidate.id === nodeId)
        const currentDefinition = currentNode ? getNodeDefinition(currentNode.type) : undefined
        const currentKey =
          currentProject &&
          currentNode &&
          currentDefinition &&
          isPreviewableDefinition(currentDefinition)
            ? nodePreviewKey(currentProject, nodeId, this.resolution)
            : null
        if (
          currentEntry &&
          currentEntry.key === key &&
          currentKey === key &&
          currentEntry.status === 'pending'
        ) {
          if (result.ok) {
            this.entries.set(nodeId, { key, status: 'ready', image: result.image })
          } else {
            this.entries.set(nodeId, { key: null, status: 'unavailable', image: null })
          }
          this.notify()
        }
      }
    } finally {
      this.running = false
    }
  }
}
