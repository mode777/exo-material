import { describe, expect, it, vi } from 'vitest'
import { defaultParams, getNodeDefinition } from '../graph/catalog'
import { serializeProject } from '../graph/project'
import type { GraphConnection, GraphNode, MaterialProject, ParamValues } from '../graph/types'
import {
  NodePreviewController,
  type DebounceScheduler,
  type NodePreviewState,
} from './nodePreviewController'
import type {
  NodePreviewEngine,
  NodePreviewImage,
  NodePreviewRenderResult,
} from './nodePreviewRenderer'

function node(id: string, type: string, params: Partial<ParamValues> = {}): GraphNode {
  const definition = getNodeDefinition(type)
  if (!definition) throw new Error(`Unknown test node type ${type}`)
  const merged = defaultParams(definition)
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) merged[key] = value
  }
  return { id, type, x: 0, y: 0, params: merged }
}

function connect(
  id: string,
  fromNode: string,
  fromPort: string,
  toNode: string,
  toPort: string,
): GraphConnection {
  return { id, from: { nodeId: fromNode, portId: fromPort }, to: { nodeId: toNode, portId: toPort } }
}

function project(nodes: GraphNode[], connections: GraphConnection[] = []): MaterialProject {
  return {
    schemaVersion: 1,
    nodes,
    connections,
    exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
  }
}

function image(r: number): NodePreviewImage {
  return { width: 1, height: 1, pixels: new Uint8ClampedArray([r, 0, 0, 255]) }
}

function settle(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

function manualDebounce() {
  let callbacks: Array<() => void> = []
  let scheduleCount = 0
  const debounce: DebounceScheduler = (callback) => {
    scheduleCount += 1
    callbacks = [callback]
    let active = true
    return () => {
      if (!active) return
      active = false
      callbacks = callbacks.filter((item) => item !== callback)
    }
  }
  return {
    debounce,
    get scheduleCount() {
      return scheduleCount
    },
    get pendingCount() {
      return callbacks.length
    },
    async flush() {
      const due = callbacks
      callbacks = []
      for (const callback of due) callback()
      await settle()
    },
  }
}

function fakeEngine(
  implementation?: (
    project: MaterialProject,
    nodeId: string,
  ) => Promise<NodePreviewRenderResult>,
) {
  const renderNodePreview = vi.fn(
    implementation ??
      (async (_project: MaterialProject, nodeId: string) => ({
        ok: true as const,
        image: image(nodeId.length),
      })),
  )
  const dispose = vi.fn()
  const engine: NodePreviewEngine = { renderNodePreview, dispose }
  return { engine, renderNodePreview, dispose }
}

describe('NodePreviewController cache', () => {
  it('reuses unchanged keys after unrelated edits', async () => {
    const debounce = manualDebounce()
    const fake = fakeEngine()
    const controller = new NodePreviewController({ engine: fake.engine, debounce: debounce.debounce })
    const initial = project([node('noise', 'noise'), node('checker', 'checker')])
    controller.setProject(initial)
    expect(fake.renderNodePreview).not.toHaveBeenCalled()
    await debounce.flush()
    expect(fake.renderNodePreview).toHaveBeenCalledTimes(2)
    const checkerState = controller.getState('checker')

    const edited = project([
      node('noise', 'noise', { scale: 16 }),
      node('checker', 'checker'),
    ])
    controller.setProject(edited)
    await debounce.flush()
    expect(fake.renderNodePreview).toHaveBeenCalledTimes(3)
    expect(fake.renderNodePreview.mock.calls[2][1]).toBe('noise')
    expect(controller.getState('checker')).toEqual(checkerState)
    controller.dispose()
  })

  it('invalidates edited nodes and downstream dependents while keeping unrelated entries', async () => {
    const debounce = manualDebounce()
    const fake = fakeEngine()
    const controller = new NodePreviewController({ engine: fake.engine, debounce: debounce.debounce })
    const initial = project(
      [
        node('noise', 'noise'),
        node('ramp', 'color-ramp'),
        node('other', 'checker'),
      ],
      [connect('c1', 'noise', 'out', 'ramp', 'in')],
    )
    controller.setProject(initial)
    await debounce.flush()
    expect(fake.renderNodePreview).toHaveBeenCalledTimes(3)
    const otherState = controller.getState('other')
    fake.renderNodePreview.mockClear()

    const edited = project(
      [
        node('noise', 'noise', { scale: 20 }),
        node('ramp', 'color-ramp'),
        node('other', 'checker'),
      ],
      initial.connections,
    )
    controller.setProject(edited)
    await debounce.flush()
    const rendered = fake.renderNodePreview.mock.calls.map((call) => call[1]).sort()
    expect(rendered).toEqual(['noise', 'ramp'])
    expect(controller.getState('other')).toEqual(otherState)
    controller.dispose()
  })

  it('removes deleted and non-previewable nodes from the cache', async () => {
    const debounce = manualDebounce()
    const fake = fakeEngine()
    const controller = new NodePreviewController({ engine: fake.engine, debounce: debounce.debounce })
    controller.setProject(
      project([
        node('noise', 'noise'),
        node('blur', 'blur'),
        node('out', 'material-output'),
      ]),
    )
    await debounce.flush()
    expect(controller.getStates().has('noise')).toBe(true)
    expect(controller.getStates().has('blur')).toBe(true)
    expect(controller.getStates().has('out')).toBe(false)

    fake.renderNodePreview.mockClear()
    controller.setProject(project([node('noise', 'material-output')]))
    await debounce.flush()
    expect(controller.getStates().has('noise')).toBe(false)
    expect(fake.renderNodePreview).not.toHaveBeenCalled()
    controller.dispose()
  })

  it('never mutates or serializes preview data into the project', async () => {
    const debounce = manualDebounce()
    const fake = fakeEngine()
    const controller = new NodePreviewController({ engine: fake.engine, debounce: debounce.debounce })
    const graph = project([node('noise', 'noise')])
    const snapshot = JSON.stringify(graph)
    controller.setProject(graph)
    await debounce.flush()
    const state = controller.getState('noise')
    expect(state.status).toBe('ready')

    expect(JSON.stringify(graph)).toBe(snapshot)
    const serialized = serializeProject(graph)
    expect(serialized).toBe(`${JSON.stringify(graph, null, 2)}\n`)
    expect(serialized).not.toContain('preview')
    expect(JSON.parse(serialized).schemaVersion).toBe(1)
    controller.dispose()
  })
})

describe('NodePreviewController scheduler', () => {
  it('only requests previews for visible nodes and defers offscreen nodes', async () => {
    const debounce = manualDebounce()
    const fake = fakeEngine()
    const controller = new NodePreviewController({ engine: fake.engine, debounce: debounce.debounce })
    controller.setVisibleNodes(new Set(['a']))
    controller.setProject(project([node('a', 'noise'), node('b', 'checker')]))
    await debounce.flush()
    expect(fake.renderNodePreview.mock.calls.map((call) => call[1])).toEqual(['a'])

    controller.setNodeVisible('b', true)
    await debounce.flush()
    expect(fake.renderNodePreview.mock.calls.map((call) => call[1])).toEqual(['a', 'b'])
    controller.dispose()
  })

  it('treats all nodes as visible when viewport visibility is unavailable', async () => {
    const debounce = manualDebounce()
    const fake = fakeEngine()
    const controller = new NodePreviewController({ engine: fake.engine, debounce: debounce.debounce })
    controller.setProject(project([node('a', 'noise'), node('b', 'checker')]))
    await debounce.flush()
    expect(fake.renderNodePreview).toHaveBeenCalledTimes(2)
    controller.dispose()
  })

  it('debounces rapid edits so previews render once after edits settle', async () => {
    const debounce = manualDebounce()
    const fake = fakeEngine()
    const controller = new NodePreviewController({ engine: fake.engine, debounce: debounce.debounce })
    controller.setProject(project([node('noise', 'noise', { scale: 4 })]))
    controller.setProject(project([node('noise', 'noise', { scale: 5 })]))
    controller.setProject(project([node('noise', 'noise', { scale: 6 })]))
    expect(debounce.pendingCount).toBe(1)
    expect(fake.renderNodePreview).not.toHaveBeenCalled()
    await debounce.flush()
    expect(fake.renderNodePreview).toHaveBeenCalledTimes(1)
    expect(fake.renderNodePreview.mock.calls[0][0].nodes[0].params.scale).toBe(6)
    controller.dispose()
  })

  it('pauses scheduling during a drag and resumes after the drag ends', async () => {
    const debounce = manualDebounce()
    const fake = fakeEngine()
    const controller = new NodePreviewController({ engine: fake.engine, debounce: debounce.debounce })
    controller.setDragging(true)
    controller.setProject(project([node('noise', 'noise')]))
    await debounce.flush()
    expect(fake.renderNodePreview).not.toHaveBeenCalled()

    controller.setDragging(false)
    await debounce.flush()
    expect(fake.renderNodePreview).toHaveBeenCalledTimes(1)

    fake.renderNodePreview.mockClear()
    controller.setDragging(true)
    controller.setProject(project([node('noise', 'noise', { scale: 9 })]))
    await debounce.flush()
    expect(fake.renderNodePreview).not.toHaveBeenCalled()
    controller.setDragging(false)
    await debounce.flush()
    expect(fake.renderNodePreview).toHaveBeenCalledTimes(1)
    controller.dispose()
  })

  it('serializes concurrent due nodes so at most one render is in flight', async () => {
    const debounce = manualDebounce()
    const pending = new Map<string, () => void>()
    let active = 0
    let maxActive = 0
    const order: string[] = []
    const fake = fakeEngine(async (_project, nodeId) => {
      active += 1
      maxActive = Math.max(maxActive, active)
      order.push(nodeId)
      await new Promise<void>((resolve) => pending.set(nodeId, resolve))
      active -= 1
      return { ok: true, image: image(nodeId.charCodeAt(0)) }
    })
    const controller = new NodePreviewController({ engine: fake.engine, debounce: debounce.debounce })
    controller.setProject(project([node('a', 'noise'), node('b', 'noise'), node('c', 'noise')]))
    await debounce.flush()
    expect(order).toEqual(['a'])
    expect(active).toBe(1)
    expect(fake.renderNodePreview).toHaveBeenCalledTimes(1)

    pending.get('a')?.()
    await settle()
    expect(order).toEqual(['a', 'b'])
    expect(active).toBe(1)
    expect(fake.renderNodePreview).toHaveBeenCalledTimes(2)

    pending.get('b')?.()
    await settle()
    expect(order).toEqual(['a', 'b', 'c'])
    expect(active).toBe(1)
    pending.get('c')?.()
    await settle()
    expect(maxActive).toBe(1)
    expect(fake.renderNodePreview).toHaveBeenCalledTimes(3)
    controller.dispose()
  })

  it('discards stale render results when the project changes in flight', async () => {
    const debounce = manualDebounce()
    const resolvers: Array<(result: NodePreviewRenderResult) => void> = []
    const fake = fakeEngine(
      () =>
        new Promise<NodePreviewRenderResult>((resolve) => {
          resolvers.push(resolve)
        }),
    )
    const controller = new NodePreviewController({ engine: fake.engine, debounce: debounce.debounce })
    controller.setProject(project([node('noise', 'noise', { scale: 4 })]))
    await debounce.flush()
    expect(fake.renderNodePreview).toHaveBeenCalledTimes(1)

    controller.setProject(project([node('noise', 'noise', { scale: 8 })]))
    await debounce.flush()
    expect(fake.renderNodePreview).toHaveBeenCalledTimes(1)

    resolvers[0]({ ok: true, image: image(1) })
    await settle()
    expect(fake.renderNodePreview).toHaveBeenCalledTimes(2)
    expect(controller.getState('noise').status).toBe('pending')

    resolvers[1]({ ok: true, image: image(2) })
    await settle()
    const state: NodePreviewState = controller.getState('noise')
    expect(state.status).toBe('ready')
    expect(state.image?.pixels[0]).toBe(2)
    controller.dispose()
  })

  it('maps failed renders to unavailable without blocking other nodes', async () => {
    const debounce = manualDebounce()
    const fake = fakeEngine(async (_project, nodeId) => {
      if (nodeId === 'a') return { ok: false, error: 'broken' }
      return { ok: true, image: image(5) }
    })
    const controller = new NodePreviewController({ engine: fake.engine, debounce: debounce.debounce })
    controller.setProject(project([node('a', 'noise'), node('b', 'checker')]))
    await debounce.flush()
    expect(controller.getState('a').status).toBe('unavailable')
    expect(controller.getState('b').status).toBe('ready')
    controller.dispose()
  })

  it('skips collapsed nodes and re-enqueues visible pending nodes when expanded', async () => {
    const debounce = manualDebounce()
    const fake = fakeEngine()
    const controller = new NodePreviewController({ engine: fake.engine, debounce: debounce.debounce })
    controller.setCollapsedNodes(['a'])
    controller.setVisibleNodes(new Set(['a', 'b']))
    controller.setProject(project([node('a', 'noise'), node('b', 'checker')]))
    await debounce.flush()
    expect(fake.renderNodePreview.mock.calls.map((call) => call[1])).toEqual(['b'])

    controller.setNodeVisible('a', true)
    await debounce.flush()
    expect(fake.renderNodePreview.mock.calls.map((call) => call[1])).toEqual(['b'])

    fake.renderNodePreview.mockClear()
    controller.setCollapsedNodes([])
    await debounce.flush()
    expect(fake.renderNodePreview.mock.calls.map((call) => call[1])).toEqual(['a'])
    expect(controller.getState('a').status).toBe('ready')
    controller.dispose()
  })

  it('reuses cached previews when a collapsed node is expanded', async () => {
    const debounce = manualDebounce()
    const fake = fakeEngine()
    const controller = new NodePreviewController({ engine: fake.engine, debounce: debounce.debounce })
    controller.setVisibleNodes(new Set(['a', 'b']))
    controller.setProject(project([node('a', 'noise'), node('b', 'checker')]))
    await debounce.flush()
    expect(fake.renderNodePreview).toHaveBeenCalledTimes(2)
    const cached = controller.getState('a')
    fake.renderNodePreview.mockClear()

    controller.setCollapsedNodes(['a'])
    await debounce.flush()
    controller.setCollapsedNodes([])
    await debounce.flush()
    expect(fake.renderNodePreview).not.toHaveBeenCalled()
    expect(controller.getState('a')).toEqual(cached)
    controller.dispose()
  })

  it('disposes the engine and cancels pending scheduling', async () => {
    const debounce = manualDebounce()
    const fake = fakeEngine()
    const controller = new NodePreviewController({ engine: fake.engine, debounce: debounce.debounce })
    controller.setProject(project([node('noise', 'noise')]))
    controller.dispose()
    await debounce.flush()
    expect(fake.dispose).toHaveBeenCalledTimes(1)
    expect(fake.renderNodePreview).not.toHaveBeenCalled()
  })
})
