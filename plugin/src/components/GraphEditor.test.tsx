// @vitest-environment jsdom
import { useState } from 'react'
import { act, cleanup, fireEvent, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defaultParams, getNodeDefinition } from '../graph/catalog'
import type { GraphConnection, GraphNode, MaterialProject, ParamValues } from '../graph/types'
import type { DebounceScheduler } from '../webgpu/nodePreviewController'
import type {
  NodePreviewEngine,
  NodePreviewImage,
  NodePreviewRenderResult,
} from '../webgpu/nodePreviewRenderer'
import { serializeProject } from '../graph/project'
import { GraphEditor } from './GraphEditor'
import {
  NODE_PREVIEW_HEIGHT,
  NODE_WIDTH,
  collapsedAnchorY,
  portCenterY,
} from './graphLayout'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function node(id: string, type: string, params: Partial<ParamValues> = {}, x = 0, y = 0): GraphNode {
  const definition = getNodeDefinition(type)
  if (!definition) throw new Error(`Unknown test node type ${type}`)
  const merged = defaultParams(definition)
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) merged[key] = value
  }
  return { id, type, x, y, params: merged }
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

function previewImage(value: number): NodePreviewImage {
  const pixels = new Uint8ClampedArray(128 * 128 * 4)
  for (let offset = 0; offset < pixels.length; offset += 4) {
    pixels[offset] = value
    pixels[offset + 1] = value
    pixels[offset + 2] = value
    pixels[offset + 3] = 255
  }
  return { width: 128, height: 128, pixels }
}

function manualDebounce() {
  let callbacks: Array<() => void> = []
  const debounce: DebounceScheduler = (callback) => {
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
    async flush() {
      const due = callbacks
      callbacks = []
      for (const callback of due) callback()
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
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
        image: previewImage(nodeId.length),
      })),
  )
  const dispose = vi.fn()
  const engine: NodePreviewEngine = { renderNodePreview, dispose }
  return { engine, renderNodePreview, dispose }
}

class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = []
  readonly observed: Element[] = []
  disconnected = false
  readonly callback: IntersectionObserverCallback
  readonly options?: IntersectionObserverInit

  constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
    this.callback = callback
    this.options = options
    FakeIntersectionObserver.instances.push(this)
  }

  observe(target: Element): void {
    this.observed.push(target)
  }

  unobserve(): void {
    // Not needed in tests.
  }

  disconnect(): void {
    this.disconnected = true
  }

  takeRecords(): IntersectionObserverEntry[] {
    return []
  }

  trigger(target: Element, isIntersecting: boolean): void {
    this.callback(
      [{ target, isIntersecting } as IntersectionObserverEntry],
      this as unknown as IntersectionObserver,
    )
  }
}

function installObserver(): typeof FakeIntersectionObserver {
  FakeIntersectionObserver.instances = []
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
  return FakeIntersectionObserver
}

function Harness({
  initial,
  engine,
  debounce,
  onProjectChange,
}: {
  initial: MaterialProject
  engine: NodePreviewEngine
  debounce: DebounceScheduler
  onProjectChange?: (project: MaterialProject) => void
}) {
  const [current, setCurrent] = useState(initial)
  return (
    <GraphEditor
      project={current}
      onChange={(next) => {
        onProjectChange?.(next)
        setCurrent(next)
      }}
      selectedNodeId={null}
      onSelectNode={() => undefined}
      previewEngine={engine}
      previewDebounce={debounce}
    />
  )
}

function previewFor(nodeId: string): HTMLElement {
  const element = document.querySelector(`[data-node-preview-id="${nodeId}"]`)
  if (!(element instanceof HTMLElement)) throw new Error(`No preview element for ${nodeId}`)
  return element
}

async function flushDebounce(debounce: { flush: () => Promise<void> }): Promise<void> {
  await act(async () => {
    await debounce.flush()
  })
}

describe('GraphEditor node previews', () => {
  it('renders visible node previews and defers offscreen nodes until they enter the viewport', async () => {
    const Observer = installObserver()
    const debounce = manualDebounce()
    const fake = fakeEngine()
    render(
      <Harness
        initial={project([node('a', 'noise'), node('b', 'checker')])}
        engine={fake.engine}
        debounce={debounce.debounce}
      />,
    )
    const observer = Observer.instances.at(-1)
    if (!observer) throw new Error('IntersectionObserver was not created')
    expect(observer.options?.root).toBe(document.querySelector('.graph-canvas'))
    expect(observer.observed.map((element) => (element as HTMLElement).dataset.nodePreviewId).sort()).toEqual([
      'a',
      'b',
    ])

    act(() => {
      observer.trigger(previewFor('a'), true)
      observer.trigger(previewFor('b'), false)
    })
    await flushDebounce(debounce)
    expect(fake.renderNodePreview).toHaveBeenCalledTimes(1)
    expect(fake.renderNodePreview.mock.calls[0][1]).toBe('a')
    expect(within(previewFor('a')).getByRole('img', { name: 'Preview for Noise a' })).toBeTruthy()
    expect(within(previewFor('b')).queryByRole('img')).toBeNull()
    expect(within(previewFor('b')).getByText('Preview pending…')).toBeTruthy()

    act(() => {
      observer.trigger(previewFor('b'), true)
    })
    await flushDebounce(debounce)
    expect(fake.renderNodePreview).toHaveBeenCalledTimes(2)
    expect(fake.renderNodePreview.mock.calls[1][1]).toBe('b')
    expect(within(previewFor('b')).getByRole('img', { name: 'Preview for Checker Pattern b' })).toBeTruthy()
  })

  it('treats nodes as visible when IntersectionObserver is unavailable', async () => {
    vi.stubGlobal('IntersectionObserver', undefined)
    const debounce = manualDebounce()
    const fake = fakeEngine()
    render(
      <Harness
        initial={project([node('a', 'noise'), node('b', 'checker')])}
        engine={fake.engine}
        debounce={debounce.debounce}
      />,
    )
    await flushDebounce(debounce)
    expect(fake.renderNodePreview.mock.calls.map((call) => call[1]).sort()).toEqual(['a', 'b'])
  })

  it('pauses preview rendering during a node drag and resumes after drop', async () => {
    const Observer = installObserver()
    const debounce = manualDebounce()
    const fake = fakeEngine()
    render(
      <Harness
        initial={project([node('a', 'noise')])}
        engine={fake.engine}
        debounce={debounce.debounce}
      />,
    )
    const observer = Observer.instances.at(-1)
    if (!observer) throw new Error('IntersectionObserver was not created')
    act(() => observer.trigger(previewFor('a'), true))
    await flushDebounce(debounce)
    expect(fake.renderNodePreview).toHaveBeenCalledTimes(1)
    fake.renderNodePreview.mockClear()

    const card = document.querySelector('[data-node-id="a"]') as HTMLElement
    const header = within(card).getByTitle('Drag to move node')
    fireEvent.mouseDown(header, { button: 0, clientX: 20, clientY: 20 })
    const scaleInput = within(card).getByLabelText('Scale')
    fireEvent.change(scaleInput, { target: { value: '12' } })
    await flushDebounce(debounce)
    expect(fake.renderNodePreview).not.toHaveBeenCalled()

    fireEvent.mouseUp(window, { clientX: 20, clientY: 20 })
    await flushDebounce(debounce)
    expect(fake.renderNodePreview).toHaveBeenCalledTimes(1)
    expect(fake.renderNodePreview.mock.calls[0][0].nodes[0].params.scale).toBe(12)
  })

  it('replaces the unavailable placeholder with an image after the node becomes evaluable', async () => {
    const Observer = installObserver()
    const debounce = manualDebounce()
    const fake = fakeEngine(async (current, nodeId) => {
      const target = current.nodes.find((item) => item.id === nodeId)
      if (!target || (target.params.scale as number) < 10) {
        return { ok: false, error: 'invalid scale' }
      }
      return { ok: true, image: previewImage(120) }
    })
    render(
      <Harness
        initial={project([node('a', 'noise', { scale: 8 })])}
        engine={fake.engine}
        debounce={debounce.debounce}
      />,
    )
    const observer = Observer.instances.at(-1)
    if (!observer) throw new Error('IntersectionObserver was not created')
    act(() => observer.trigger(previewFor('a'), true))
    await flushDebounce(debounce)
    expect(within(previewFor('a')).getByText('Preview unavailable')).toBeTruthy()
    expect(document.querySelector('[role="alert"]')).toBeNull()

    const card = document.querySelector('[data-node-id="a"]') as HTMLElement
    fireEvent.change(within(card).getByLabelText('Scale'), { target: { value: '12' } })
    await flushDebounce(debounce)
    expect(within(previewFor('a')).queryByText('Preview unavailable')).toBeNull()
    expect(within(previewFor('a')).getByRole('img', { name: 'Preview for Noise a' })).toBeTruthy()
    expect(document.querySelector('[role="alert"]')).toBeNull()
  })

  it('aligns wires with shifted previewable ports and keeps non-previewable geometry unchanged', () => {
    const debounce = manualDebounce()
    const fake = fakeEngine()
    const { container } = render(
      <GraphEditor
        project={project(
          [
            node('noise', 'noise', {}, 0, 0),
            node('out', 'material-output', {}, 300, 0),
            node('ramp', 'color-ramp', {}, 300, 200),
            { id: 'mystery', type: 'unknown-type', x: 400, y: 0, params: {} },
          ],
          [
            connect('c1', 'noise', 'out', 'out', 'baseColor'),
            connect('c2', 'noise', 'out', 'ramp', 'in'),
          ],
        )}
        onChange={vi.fn()}
        selectedNodeId={null}
        onSelectNode={vi.fn()}
        previewEngine={fake.engine}
        previewDebounce={debounce.debounce}
      />,
    )
    const sourceY = portCenterY(0, NODE_PREVIEW_HEIGHT)
    const nonPreviewTargetY = portCenterY(0)
    const previewTargetY = 200 + portCenterY(0, NODE_PREVIEW_HEIGHT)
    const wire1 = container.querySelector('.wire[data-connection-id="c1"]')
    const wire2 = container.querySelector('.wire[data-connection-id="c2"]')
    expect(wire1?.getAttribute('d')).toBe(
      `M ${NODE_WIDTH} ${sourceY} C ${NODE_WIDTH + 40} ${sourceY}, 260 ${nonPreviewTargetY}, 300 ${nonPreviewTargetY}`,
    )
    expect(wire2?.getAttribute('d')).toBe(
      `M ${NODE_WIDTH} ${sourceY} C ${NODE_WIDTH + 40} ${sourceY}, 260 ${previewTargetY}, 300 ${previewTargetY}`,
    )
    expect(container.querySelector('[data-node-id="noise"] .node-preview')).toBeTruthy()
    expect(container.querySelector('[data-node-id="ramp"] .node-preview')).toBeTruthy()
    expect(container.querySelector('[data-node-id="out"] .node-preview')).toBeNull()
    const unknown = container.querySelector('[data-node-id="mystery"]')
    expect(unknown?.classList.contains('node-unknown')).toBe(true)
    expect(unknown?.querySelector('.node-preview')).toBeNull()
  })

  it('toggles collapsed state independently per node without changing the project', () => {
    const debounce = manualDebounce()
    const fake = fakeEngine()
    const onChange = vi.fn()
    const initial = project([
      node('a', 'noise', {}, 0, 0),
      node('b', 'checker', {}, 0, 200),
    ])
    const serialized = serializeProject(initial)
    const { container } = render(
      <GraphEditor
        project={initial}
        onChange={onChange}
        selectedNodeId={null}
        onSelectNode={vi.fn()}
        previewEngine={fake.engine}
        previewDebounce={debounce.debounce}
      />,
    )
    const cardA = container.querySelector('[data-node-id="a"]') as HTMLElement
    const cardB = container.querySelector('[data-node-id="b"]') as HTMLElement
    fireEvent.click(within(cardA).getByRole('button', { name: 'Collapse a' }))

    expect(cardA.classList.contains('collapsed')).toBe(true)
    expect(cardA.querySelector('.node-preview')).toBeNull()
    expect(cardA.querySelector('.node-ports')).toBeNull()
    expect(cardB.classList.contains('collapsed')).toBe(false)
    expect(cardB.querySelector('.node-preview')).toBeTruthy()
    expect(cardB.querySelector('.node-ports')).toBeTruthy()
    expect(
      within(cardA).getByRole('button', { name: 'Expand a' }).getAttribute('aria-expanded'),
    ).toBe('false')
    expect(
      within(cardB).getByRole('button', { name: 'Collapse b' }).getAttribute('aria-expanded'),
    ).toBe('true')
    expect(onChange).not.toHaveBeenCalled()
    expect(serializeProject(initial)).toBe(serialized)
    expect(serializeProject(initial)).not.toContain('collapsed')
  })

  it('anchors wires to collapsed card headers and restores port anchors when expanded', () => {
    const debounce = manualDebounce()
    const fake = fakeEngine()
    const onChange = vi.fn()
    const initial = project(
      [
        node('noise', 'noise', {}, 0, 0),
        node('out', 'material-output', {}, 300, 0),
      ],
      [connect('c1', 'noise', 'out', 'out', 'baseColor')],
    )
    const { container } = render(
      <GraphEditor
        project={initial}
        onChange={onChange}
        selectedNodeId={null}
        onSelectNode={vi.fn()}
        previewEngine={fake.engine}
        previewDebounce={debounce.debounce}
      />,
    )
    const wirePath = () =>
      container.querySelector('.wire[data-connection-id="c1"]')?.getAttribute('d')
    const expandedSourceY = portCenterY(0, NODE_PREVIEW_HEIGHT)
    const expandedTargetY = portCenterY(0)
    const collapsedY = collapsedAnchorY()

    expect(wirePath()).toBe(
      `M ${NODE_WIDTH} ${expandedSourceY} C ${NODE_WIDTH + 40} ${expandedSourceY}, 260 ${expandedTargetY}, 300 ${expandedTargetY}`,
    )
    const noiseCard = container.querySelector('[data-node-id="noise"]') as HTMLElement
    const outCard = container.querySelector('[data-node-id="out"]') as HTMLElement

    fireEvent.click(within(noiseCard).getByRole('button', { name: 'Collapse noise' }))
    expect(wirePath()).toBe(
      `M ${NODE_WIDTH} ${collapsedY} C ${NODE_WIDTH + 40} ${collapsedY}, 260 ${expandedTargetY}, 300 ${expandedTargetY}`,
    )

    fireEvent.click(within(outCard).getByRole('button', { name: 'Collapse out' }))
    expect(wirePath()).toBe(
      `M ${NODE_WIDTH} ${collapsedY} C ${NODE_WIDTH + 40} ${collapsedY}, 260 ${collapsedY}, 300 ${collapsedY}`,
    )

    fireEvent.click(within(noiseCard).getByRole('button', { name: 'Expand noise' }))
    expect(wirePath()).toBe(
      `M ${NODE_WIDTH} ${expandedSourceY} C ${NODE_WIDTH + 40} ${expandedSourceY}, 260 ${collapsedY}, 300 ${collapsedY}`,
    )

    fireEvent.click(within(outCard).getByRole('button', { name: 'Expand out' }))
    expect(wirePath()).toBe(
      `M ${NODE_WIDTH} ${expandedSourceY} C ${NODE_WIDTH + 40} ${expandedSourceY}, 260 ${expandedTargetY}, 300 ${expandedTargetY}`,
    )
    expect(onChange).not.toHaveBeenCalled()
    expect(serializeProject(initial)).not.toContain('collapsed')
  })

  it('skips collapsed node previews, re-enqueues them on expand, and reuses cached previews', async () => {
    const Observer = installObserver()
    const debounce = manualDebounce()
    const fake = fakeEngine()
    const { container } = render(
      <Harness
        initial={project([node('a', 'noise'), node('b', 'checker')])}
        engine={fake.engine}
        debounce={debounce.debounce}
      />,
    )
    const cardA = container.querySelector('[data-node-id="a"]') as HTMLElement
    fireEvent.click(within(cardA).getByRole('button', { name: 'Collapse a' }))
    expect(container.querySelector('[data-node-preview-id="a"]')).toBeNull()
    const collapsedObserver = Observer.instances.at(-1)
    if (!collapsedObserver) throw new Error('IntersectionObserver was not created')
    expect(
      collapsedObserver.observed.map((element) => (element as HTMLElement).dataset.nodePreviewId),
    ).toEqual(['b'])

    act(() => collapsedObserver.trigger(previewFor('b'), true))
    await flushDebounce(debounce)
    expect(fake.renderNodePreview.mock.calls.map((call) => call[1])).toEqual(['b'])
    expect(within(previewFor('b')).getByRole('img', { name: 'Preview for Checker Pattern b' })).toBeTruthy()
    fake.renderNodePreview.mockClear()

    fireEvent.click(within(cardA).getByRole('button', { name: 'Expand a' }))
    expect(container.querySelector('[data-node-preview-id="a"]')).toBeTruthy()
    const expandedObserver = Observer.instances.at(-1)
    if (!expandedObserver) throw new Error('IntersectionObserver was not created')
    expect(
      expandedObserver.observed
        .map((element) => (element as HTMLElement).dataset.nodePreviewId)
        .sort(),
    ).toEqual(['a', 'b'])
    act(() => {
      expandedObserver.trigger(previewFor('a'), true)
      expandedObserver.trigger(previewFor('b'), true)
    })
    await flushDebounce(debounce)
    expect(fake.renderNodePreview.mock.calls.map((call) => call[1])).toEqual(['a'])
    expect(within(previewFor('a')).getByRole('img', { name: 'Preview for Noise a' })).toBeTruthy()
    expect(within(previewFor('b')).getByRole('img', { name: 'Preview for Checker Pattern b' })).toBeTruthy()
  })
})
