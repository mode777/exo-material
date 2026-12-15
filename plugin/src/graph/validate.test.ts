import { describe, expect, it } from 'vitest'
import {
  PBR_MAPS,
  defaultParams,
  getNodeDefinition,
  type PbrMap,
} from './catalog'
import type {
  ExportSettings,
  GraphConnection,
  GraphNode,
  MaterialProject,
  ParamValues,
} from './types'
import { checkNewConnection, validateProject } from './validate'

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
  return {
    id,
    from: { nodeId: fromNode, portId: fromPort },
    to: { nodeId: toNode, portId: toPort },
  }
}

function project(
  nodes: GraphNode[],
  connections: GraphConnection[] = [],
  exportSettings: ExportSettings = { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
): MaterialProject {
  return { schemaVersion: 1, nodes, connections, exportSettings }
}

function validProject(): MaterialProject {
  return project(
    [node('mat', 'material'), node('out', 'map-output', { map: 'baseColor' })],
    [connect('c1', 'mat', 'diffuse', 'out', 'in')],
  )
}

function codes(material: MaterialProject): string[] {
  return validateProject(material).map((issue) => issue.code)
}

describe('validateProject', () => {
  it('accepts a complete graph with a connected map output', () => {
    expect(validateProject(validProject())).toEqual([])
  })

  it('accepts every PBR map with a matching source kind', () => {
    const sourcePorts: Record<PbrMap, string> = {
      baseColor: 'diffuse',
      normal: 'normal',
      roughness: 'roughness',
      metalness: 'metalness',
      ao: 'ao',
      height: 'height',
    }
    for (const map of PBR_MAPS) {
      const graph = project(
        [node('mat', 'material'), node('out', 'map-output', { map })],
        [connect('c1', 'mat', sourcePorts[map], 'out', 'in')],
      )
      expect(validateProject(graph)).toEqual([])
    }
  })

  it('reports missing map outputs', () => {
    expect(codes(project([]))).toContain('missing-map-output')
    expect(codes(project([node('mat', 'material')]))).toContain('missing-map-output')
  })

  it('reports unknown node types, duplicate ids and invalid positions', () => {
    const graph = project([
      node('a', 'noise'),
      node('a', 'noise'),
      { id: 'x', type: 'mystery', x: 0, y: 0, params: {} },
      { ...node('bad-pos', 'noise'), x: Number.NaN },
    ])
    const result = codes(graph)
    expect(result).toContain('duplicate-node-id')
    expect(result).toContain('unknown-node-type')
    expect(result).toContain('invalid-node-position')
  })

  it('reports invalid parameters and export settings', () => {
    const graph = project(
      [
        node('noise', 'noise', { scale: 0 }),
        node('ramp', 'color-ramp', { low: 'red' }),
        node('mat', 'material'),
        node('out', 'map-output', { map: 'baseColor' }),
      ],
      [connect('c1', 'mat', 'diffuse', 'out', 'in')],
      { resolution: '8k' as '2k', format: 'webp' as 'png', jpgQuality: 2 },
    )
    const result = codes(graph)
    expect(result.filter((code) => code === 'invalid-param').length).toBe(2)
    expect(result.filter((code) => code === 'invalid-export-settings').length).toBe(3)
  })

  it('reports duplicate map outputs', () => {
    const graph = project(
      [
        node('mat', 'material'),
        node('out1', 'map-output', { map: 'baseColor' }),
        node('out2', 'map-output', { map: 'baseColor' }),
      ],
      [
        connect('c1', 'mat', 'diffuse', 'out1', 'in'),
        connect('c2', 'mat', 'diffuse', 'out2', 'in'),
      ],
    )
    expect(codes(graph)).toContain('duplicate-map-output')
  })

  it('reports incompatible port kinds and map output kinds', () => {
    const graph = project(
      [
        node('noise', 'noise'),
        node('blur', 'blur'),
        node('mat', 'material'),
        node('out', 'map-output', { map: 'baseColor' }),
      ],
      [
        connect('c1', 'noise', 'out', 'blur', 'in'),
        connect('c2', 'noise', 'out', 'out', 'in'),
        connect('c3', 'mat', 'normal', 'blur', 'in'),
      ],
    )
    const result = codes(graph)
    expect(result.filter((code) => code === 'invalid-connection').length).toBeGreaterThanOrEqual(3)
    expect(result).toContain('multiple-input-connections')
  })

  it('reports duplicate connections, duplicate ids and missing required inputs', () => {
    const graph = project(
      [node('mat', 'material'), node('out', 'map-output', { map: 'baseColor' })],
      [
        connect('c1', 'mat', 'diffuse', 'out', 'in'),
        connect('c1', 'mat', 'diffuse', 'out', 'in'),
      ],
    )
    const result = codes(graph)
    expect(result).toContain('duplicate-connection-id')
    expect(result).toContain('duplicate-connection')

    const unconnected = project([node('mat', 'material'), node('out', 'map-output')])
    expect(codes(unconnected)).toContain('missing-required-input')
  })

  it('reports multiple connections into one input', () => {
    const graph = project(
      [
        node('mat1', 'material'),
        node('mat2', 'material'),
        node('out', 'map-output', { map: 'baseColor' }),
      ],
      [
        connect('c1', 'mat1', 'diffuse', 'out', 'in'),
        connect('c2', 'mat2', 'diffuse', 'out', 'in'),
      ],
    )
    expect(codes(graph)).toContain('multiple-input-connections')
  })

  it('reports cycles', () => {
    const graph = project(
      [
        node('blur1', 'blur'),
        node('blur2', 'blur'),
        node('mat', 'material'),
        node('out', 'map-output', { map: 'baseColor' }),
      ],
      [
        connect('c0', 'mat', 'diffuse', 'out', 'in'),
        connect('c1', 'blur1', 'out', 'blur2', 'in'),
        connect('c2', 'blur2', 'out', 'blur1', 'in'),
      ],
    )
    expect(codes(graph)).toContain('cycle')
  })

  it('allows optional inputs to stay unconnected', () => {
    const graph = project(
      [
        node('mat', 'material'),
        node('split', 'channel-split'),
        node('merge', 'channel-merge'),
        node('math', 'math'),
        node('out', 'map-output', { map: 'baseColor' }),
      ],
      [
        connect('c1', 'mat', 'diffuse', 'split', 'in'),
        connect('c2', 'split', 'r', 'merge', 'r'),
        connect('c3', 'split', 'g', 'merge', 'g'),
        connect('c4', 'split', 'b', 'merge', 'b'),
        connect('c5', 'merge', 'out', 'out', 'in'),
        connect('c6', 'split', 'a', 'math', 'a'),
      ],
    )
    expect(validateProject(graph)).toEqual([])
  })

  it('rejects invalid new connections including cycles and duplicates', () => {
    const graph = project(
      [node('noise', 'noise'), node('blur1', 'blur'), node('blur2', 'blur')],
      [connect('c1', 'blur1', 'out', 'blur2', 'in')],
    )
    expect(
      checkNewConnection(
        graph,
        { nodeId: 'noise', portId: 'out' },
        { nodeId: 'blur1', portId: 'in' },
      ),
    ).toMatch(/Cannot connect/)
    expect(
      checkNewConnection(
        graph,
        { nodeId: 'missing', portId: 'out' },
        { nodeId: 'blur1', portId: 'in' },
      ),
    ).toMatch(/does not exist/)
    expect(
      checkNewConnection(
        graph,
        { nodeId: 'blur1', portId: 'out' },
        { nodeId: 'blur2', portId: 'in' },
      ),
    ).toBe('Connection already exists.')
    expect(
      checkNewConnection(
        graph,
        { nodeId: 'blur2', portId: 'out' },
        { nodeId: 'blur1', portId: 'in' },
      ),
    ).toBe('Connection would create a cycle.')
  })
})
