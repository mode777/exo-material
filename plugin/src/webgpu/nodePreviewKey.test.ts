import { describe, expect, it } from 'vitest'
import { defaultParams, getNodeDefinition } from '../graph/catalog'
import type { GraphConnection, GraphNode, MaterialProject, ParamValues } from '../graph/types'
import { nodePreviewKey } from './nodePreviewKey'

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

describe('nodePreviewKey', () => {
  it('keeps the key stable across unrelated edits and node moves', () => {
    const base = project(
      [
        node('noise', 'noise', { scale: 8 }),
        node('ramp', 'color-ramp'),
        node('other', 'checker', { scale: 4 }),
      ],
      [connect('c1', 'noise', 'out', 'ramp', 'in')],
    )
    const key = nodePreviewKey(base, 'ramp')
    expect(key).toBeTruthy()

    const unrelated = project(
      [
        { ...base.nodes[0], x: 500, y: 200 },
        { ...base.nodes[1], x: 30, y: 20 },
        node('other', 'checker', { scale: 12 }),
      ],
      [connect('c1', 'noise', 'out', 'ramp', 'in')],
    )
    expect(nodePreviewKey(unrelated, 'ramp')).toBe(key)
  })

  it('changes the key when the node type, params, or upstream params change', () => {
    const base = project(
      [
        node('noise', 'noise', { scale: 8 }),
        node('ramp', 'color-ramp', { high: '#ffffff' }),
      ],
      [connect('c1', 'noise', 'out', 'ramp', 'in')],
    )
    const key = nodePreviewKey(base, 'ramp')

    const ownParam = project(
      [base.nodes[0], node('ramp', 'color-ramp', { high: '#ff0000' })],
      base.connections,
    )
    expect(nodePreviewKey(ownParam, 'ramp')).not.toBe(key)

    const upstreamParam = project(
      [node('noise', 'noise', { scale: 16 }), base.nodes[1]],
      base.connections,
    )
    expect(nodePreviewKey(upstreamParam, 'ramp')).not.toBe(key)

    const typeChange = project(
      [base.nodes[0], node('ramp', 'blur')],
      base.connections,
    )
    expect(nodePreviewKey(typeChange, 'ramp')).not.toBe(key)
  })

  it('changes the key when a connection or source path changes', () => {
    const base = project(
      [
        node('noise', 'noise'),
        node('gradient', 'gradient'),
        node('ramp', 'color-ramp'),
      ],
      [connect('c1', 'noise', 'out', 'ramp', 'in')],
    )
    const key = nodePreviewKey(base, 'ramp')
    const reconnected = project(base.nodes, [
      connect('c1', 'gradient', 'out', 'ramp', 'in'),
    ])
    expect(nodePreviewKey(reconnected, 'ramp')).not.toBe(key)

    const image = project([node('img', 'image', { path: '/a.png' })])
    const imageKey = nodePreviewKey(image, 'img')
    const changedPath = project([node('img', 'image', { path: '/b.png' })])
    expect(nodePreviewKey(changedPath, 'img')).not.toBe(imageKey)

    const material = project([node('mat', 'material', { folder: '/rocks' })])
    const materialKey = nodePreviewKey(material, 'mat')
    const changedFolder = project([node('mat', 'material', { folder: '/stone' })])
    expect(nodePreviewKey(changedFolder, 'mat')).not.toBe(materialKey)
  })

  it('includes the resolution and returns null for a missing node', () => {
    const graph = project([node('noise', 'noise')])
    expect(nodePreviewKey(graph, 'noise', 128)).not.toBe(nodePreviewKey(graph, 'noise', 256))
    expect(nodePreviewKey(graph, 'missing')).toBeNull()
  })
})
