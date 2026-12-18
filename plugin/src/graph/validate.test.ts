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

function legacyMapOutput(id: string, map = 'baseColor'): GraphNode {
  return { id, type: 'map-output', x: 0, y: 0, params: { map } }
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
    [node('mat', 'material'), node('out', 'material-output')],
    [connect('c1', 'mat', 'diffuse', 'out', 'baseColor')],
  )
}

function codes(material: MaterialProject): string[] {
  return validateProject(material).map((issue) => issue.code)
}

describe('validateProject', () => {
  it('accepts a complete graph with a connected Material Output', () => {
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
    const connections = [
      connect('c1', 'mat', 'diffuse', 'out', 'baseColor'),
      ...PBR_MAPS.filter((map) => map !== 'baseColor').map((map) =>
        connect(`c-${map}`, 'mat', sourcePorts[map], 'out', map),
      ),
    ]
    const graph = project([node('mat', 'material'), node('out', 'material-output')], connections)
    expect(validateProject(graph)).toEqual([])
  })

  it('reports missing Material Output nodes without a node id', () => {
    for (const graph of [project([]), project([node('mat', 'material')])]) {
      const issue = validateProject(graph).find((item) => item.code === 'missing-material-output')
      expect(issue).toBeDefined()
      expect(issue?.severity).toBe('error')
      expect(issue?.nodeId).toBeUndefined()
    }
  })

  it('reports duplicate Material Output nodes', () => {
    const graph = project(
      [
        node('mat', 'material'),
        node('out1', 'material-output'),
        node('out2', 'material-output'),
      ],
      [
        connect('c1', 'mat', 'diffuse', 'out1', 'baseColor'),
        connect('c2', 'mat', 'diffuse', 'out2', 'baseColor'),
      ],
    )
    const issues = validateProject(graph)
    const duplicate = issues.find((issue) => issue.code === 'duplicate-material-output')
    expect(duplicate?.nodeId).toBe('out2')
    expect(duplicate?.message).toContain('out2')
  })

  it('requires Base Color / Diffuse and allows optional maps to remain unconnected', () => {
    const unconnected = project([node('mat', 'material'), node('out', 'material-output')])
    expect(codes(unconnected)).toContain('missing-required-input')

    const optionalOnly = project(
      [node('mat', 'material'), node('out', 'material-output')],
      [connect('c1', 'mat', 'roughness', 'out', 'roughness')],
    )
    const issues = validateProject(optionalOnly)
    expect(issues.some((issue) => issue.code === 'missing-required-input')).toBe(true)

    const baseOnly = project(
      [node('mat', 'material'), node('out', 'material-output')],
      [connect('c1', 'mat', 'diffuse', 'out', 'baseColor')],
    )
    expect(validateProject(baseOnly)).toEqual([])
  })

  it('reports legacy map-output nodes as unsupported without migration', () => {
    const graph = project(
      [node('mat', 'material'), node('out', 'material-output'), legacyMapOutput('legacy')],
      [connect('c1', 'mat', 'diffuse', 'out', 'baseColor')],
    )
    const issues = validateProject(graph)
    const unknown = issues.find(
      (issue) => issue.code === 'unknown-node-type' && issue.nodeId === 'legacy',
    )
    expect(unknown?.message).toContain('map-output')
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
        node('out', 'material-output'),
      ],
      [connect('c1', 'mat', 'diffuse', 'out', 'baseColor')],
      { resolution: '8k' as '2k', format: 'webp' as 'png', jpgQuality: 2 },
    )
    const result = codes(graph)
    expect(result.filter((code) => code === 'invalid-param').length).toBe(2)
    expect(result.filter((code) => code === 'invalid-export-settings').length).toBe(3)
  })

  it('reports incompatible port kinds for map ports', () => {
    const graph = project(
      [
        node('noise', 'noise'),
        node('blur', 'blur'),
        node('ramp', 'color-ramp'),
        node('mat', 'material'),
        node('out', 'material-output'),
      ],
      [
        connect('c0', 'mat', 'diffuse', 'out', 'baseColor'),
        connect('c1', 'noise', 'out', 'blur', 'in'),
        connect('c2', 'noise', 'out', 'out', 'baseColor'),
        connect('c3', 'ramp', 'out', 'out', 'normal'),
      ],
    )
    const result = codes(graph)
    expect(result.filter((code) => code === 'invalid-connection').length).toBe(3)
  })

  it('rejects incompatible connections through checkNewConnection', () => {
    const graph = project([node('noise', 'noise'), node('ramp', 'color-ramp'), node('out', 'material-output')])
    expect(
      checkNewConnection(
        graph,
        { nodeId: 'noise', portId: 'out' },
        { nodeId: 'out', portId: 'baseColor' },
      ),
    ).toMatch(/Cannot connect gray output/)
    expect(
      checkNewConnection(
        graph,
        { nodeId: 'ramp', portId: 'out' },
        { nodeId: 'out', portId: 'normal' },
      ),
    ).toMatch(/Cannot connect color output/)
  })

  it('accepts normal connections for Blend Normal and rejects color or gray outputs into A/B', () => {
    const graph = project(
      [node('mat', 'material'), node('blend', 'blend-normal'), node('out', 'material-output')],
      [
        connect('c1', 'mat', 'diffuse', 'out', 'baseColor'),
        connect('c2', 'mat', 'normal', 'blend', 'a'),
        connect('c3', 'mat', 'normal', 'blend', 'b'),
        connect('c4', 'mat', 'roughness', 'blend', 'factor'),
        connect('c5', 'blend', 'out', 'out', 'normal'),
      ],
    )
    expect(validateProject(graph)).toEqual([])
    const sources = project([
      node('mat', 'material'),
      node('blend', 'blend-normal'),
      node('ramp', 'color-ramp'),
      node('noise', 'noise'),
    ])
    expect(
      checkNewConnection(
        sources,
        { nodeId: 'ramp', portId: 'out' },
        { nodeId: 'blend', portId: 'a' },
      ),
    ).toMatch(/Cannot connect color output/)
    expect(
      checkNewConnection(
        sources,
        { nodeId: 'noise', portId: 'out' },
        { nodeId: 'blend', portId: 'b' },
      ),
    ).toMatch(/Cannot connect gray output/)

    const invalid = project(
      [
        node('mat', 'material'),
        node('blend', 'blend-normal'),
        node('ramp', 'color-ramp'),
        node('noise', 'noise'),
        node('out', 'material-output'),
      ],
      [
        connect('c1', 'mat', 'diffuse', 'out', 'baseColor'),
        connect('c2', 'ramp', 'out', 'blend', 'a'),
        connect('c3', 'noise', 'out', 'blend', 'b'),
        connect('c4', 'noise', 'out', 'blend', 'factor'),
      ],
    )
    expect(codes(invalid).filter((code) => code === 'invalid-connection')).toHaveLength(2)
  })

  it('reports duplicate connections, duplicate ids and missing required inputs', () => {
    const graph = project(
      [node('mat', 'material'), node('out', 'material-output')],
      [
        connect('c1', 'mat', 'diffuse', 'out', 'baseColor'),
        connect('c1', 'mat', 'diffuse', 'out', 'baseColor'),
      ],
    )
    const result = codes(graph)
    expect(result).toContain('duplicate-connection-id')
    expect(result).toContain('duplicate-connection')

    const unconnected = project([node('mat', 'material'), node('out', 'material-output')])
    expect(codes(unconnected)).toContain('missing-required-input')
  })

  it('reports multiple connections into one input', () => {
    const graph = project(
      [
        node('mat1', 'material'),
        node('mat2', 'material'),
        node('out', 'material-output'),
      ],
      [
        connect('c1', 'mat1', 'diffuse', 'out', 'baseColor'),
        connect('c2', 'mat2', 'diffuse', 'out', 'baseColor'),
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
        node('out', 'material-output'),
      ],
      [
        connect('c0', 'mat', 'diffuse', 'out', 'baseColor'),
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
        node('out', 'material-output'),
      ],
      [
        connect('c1', 'mat', 'diffuse', 'split', 'in'),
        connect('c2', 'split', 'r', 'merge', 'r'),
        connect('c3', 'split', 'g', 'merge', 'g'),
        connect('c4', 'split', 'b', 'merge', 'b'),
        connect('c5', 'merge', 'out', 'out', 'baseColor'),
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
