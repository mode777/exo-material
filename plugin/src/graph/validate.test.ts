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

  it('accepts normal Mix connections and rejects color or gray outputs into A/B', () => {
    const graph = project(
      [
        node('mat', 'material'),
        node('blend', 'mix', { dataType: 'normal' }),
        node('out', 'material-output'),
      ],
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
      node('blend', 'mix', { dataType: 'normal' }),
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
        node('blend', 'mix', { dataType: 'normal' }),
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

  it('validates Mix Color, Float and Normal port kinds in both directions', () => {
    const color = project(
      [
        node('mat', 'material'),
        node('mix', 'mix', { dataType: 'color' }),
        node('out', 'material-output'),
      ],
      [
        connect('c1', 'mat', 'diffuse', 'mix', 'a'),
        connect('c2', 'mat', 'diffuse', 'mix', 'b'),
        connect('c3', 'mix', 'out', 'out', 'baseColor'),
      ],
    )
    expect(validateProject(color)).toEqual([])

    const gray = project(
      [
        node('mat', 'material'),
        node('mix', 'mix', { dataType: 'gray' }),
        node('out', 'material-output'),
      ],
      [
        connect('c1', 'mat', 'diffuse', 'out', 'baseColor'),
        connect('c2', 'mat', 'roughness', 'mix', 'a'),
        connect('c3', 'mat', 'metalness', 'mix', 'b'),
        connect('c4', 'mix', 'out', 'out', 'roughness'),
      ],
    )
    expect(validateProject(gray)).toEqual([])

    const normal = project(
      [
        node('mat', 'material'),
        node('mix', 'mix', { dataType: 'normal' }),
        node('out', 'material-output'),
      ],
      [
        connect('c1', 'mat', 'diffuse', 'out', 'baseColor'),
        connect('c2', 'mat', 'normal', 'mix', 'a'),
        connect('c3', 'mat', 'normal', 'mix', 'b'),
        connect('c4', 'mix', 'out', 'out', 'normal'),
      ],
    )
    expect(validateProject(normal)).toEqual([])

    const mismatches = project([
      node('mat', 'material'),
      node('mix-color', 'mix', { dataType: 'color' }),
      node('mix-gray', 'mix', { dataType: 'gray' }),
      node('mix-normal', 'mix', { dataType: 'normal' }),
      node('out', 'material-output'),
    ])
    const rejectionCases: Array<[string, string, string, string, RegExp]> = [
      ['mat', 'roughness', 'mix-color', 'a', /Cannot connect gray output "Roughness" to color input "A"/],
      ['mat', 'normal', 'mix-gray', 'b', /Cannot connect normal output "Normal" to gray input "B"/],
      ['mat', 'diffuse', 'mix-normal', 'a', /Cannot connect color output "Diffuse" to normal input "A"/],
      ['mix-color', 'out', 'out', 'normal', /Cannot connect color output "Output" to normal input "Normal/],
      ['mix-gray', 'out', 'out', 'baseColor', /Cannot connect gray output "Output" to color input "Base Color/],
      ['mix-normal', 'out', 'out', 'baseColor', /Cannot connect normal output "Output" to color input "Base Color/],
    ]
    for (const [fromNode, fromPort, toNode, toPort, pattern] of rejectionCases) {
      const error = checkNewConnection(
        mismatches,
        { nodeId: fromNode, portId: fromPort },
        { nodeId: toNode, portId: toPort },
      )
      expect(error).toMatch(pattern)
    }
  })

  it('accepts an unconnected Mix Factor, reports missing A/B and invalidates connections after dataType changes', () => {
    const missing = project(
      [node('mat', 'material'), node('mix', 'mix'), node('out', 'material-output')],
      [connect('c1', 'mat', 'diffuse', 'out', 'baseColor')],
    )
    const missingIssues = validateProject(missing).filter(
      (issue) => issue.code === 'missing-required-input' && issue.nodeId === 'mix',
    )
    expect(missingIssues).toHaveLength(2)
    expect(missingIssues.map((issue) => issue.message)).toEqual([
      expect.stringContaining('Required input "A"'),
      expect.stringContaining('Required input "B"'),
    ])
    expect(
      validateProject(missing).some(
        (issue) => issue.code === 'missing-required-input' && issue.message.includes('"Factor"'),
      ),
    ).toBe(false)

    const color = project(
      [
        node('mat', 'material'),
        node('mix', 'mix', { dataType: 'color' }),
        node('out', 'material-output'),
      ],
      [
        connect('c1', 'mat', 'diffuse', 'mix', 'a'),
        connect('c2', 'mat', 'diffuse', 'mix', 'b'),
        connect('c3', 'mix', 'out', 'out', 'baseColor'),
      ],
    )
    expect(validateProject(color)).toEqual([])
    const changed: MaterialProject = {
      ...color,
      nodes: color.nodes.map((item) =>
        item.id === 'mix' ? { ...item, params: { ...item.params, dataType: 'normal' } } : item,
      ),
    }
    const changedIssues = validateProject(changed)
    expect(changedIssues.filter((issue) => issue.code === 'invalid-connection')).toHaveLength(3)
  })

  it('reports legacy blend-normal nodes as unknown without migration', () => {
    const graph = project(
      [
        node('mat', 'material'),
        node('out', 'material-output'),
        { id: 'legacy-blend', type: 'blend-normal', x: 0, y: 0, params: { opacity: 0.5 } },
      ],
      [connect('c1', 'mat', 'diffuse', 'out', 'baseColor')],
    )
    const issue = validateProject(graph).find(
      (candidate) => candidate.code === 'unknown-node-type' && candidate.nodeId === 'legacy-blend',
    )
    expect(issue?.message).toContain('blend-normal')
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

  it('permits replacing an occupied input, rejects exact duplicates, and keeps multiple-connection validation', () => {
    const occupied = project(
      [
        node('mat1', 'material'),
        node('mat2', 'material'),
        node('out', 'material-output'),
      ],
      [connect('c1', 'mat1', 'diffuse', 'out', 'baseColor')],
    )
    expect(
      checkNewConnection(
        occupied,
        { nodeId: 'mat2', portId: 'diffuse' },
        { nodeId: 'out', portId: 'baseColor' },
      ),
    ).toBeNull()
    expect(
      checkNewConnection(
        occupied,
        { nodeId: 'mat1', portId: 'diffuse' },
        { nodeId: 'out', portId: 'baseColor' },
      ),
    ).toBe('Connection already exists.')

    const invalid = project(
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
    expect(codes(invalid)).toContain('multiple-input-connections')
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

describe('material port kind and material channels validation', () => {
  it('accepts material-to-material connections and rejects material/texture kind mismatches both ways', () => {
    const valid = project(
      [
        node('mat', 'material'),
        node('compose', 'compose-material'),
        node('decompose', 'decompose-material'),
        node('out', 'material-output'),
      ],
      [
        connect('c1', 'mat', 'diffuse', 'compose', 'baseColor'),
        connect('c2', 'compose', 'material', 'decompose', 'material'),
        connect('c3', 'compose', 'material', 'out', 'material'),
      ],
    )
    expect(validateProject(valid)).toEqual([])

    const graph = project([
      node('mat', 'material'),
      node('compose', 'compose-material'),
      node('decompose', 'decompose-material'),
      node('blur', 'blur'),
      node('math', 'math'),
      node('blend', 'mix', { dataType: 'normal' }),
    ])
    const mismatches: Array<[string, string, string, string, RegExp]> = [
      ['compose', 'material', 'blur', 'in', /Cannot connect material output/],
      ['blur', 'out', 'decompose', 'material', /Cannot connect color output/],
      ['compose', 'material', 'math', 'a', /Cannot connect material output/],
      ['compose', 'material', 'blend', 'a', /Cannot connect material output/],
      ['mat', 'normal', 'decompose', 'material', /Cannot connect normal output/],
    ]
    for (const [fromNode, fromPort, toNode, toPort, pattern] of mismatches) {
      const error = checkNewConnection(
        graph,
        { nodeId: fromNode, portId: fromPort },
        { nodeId: toNode, portId: toPort },
      )
      expect(error).toMatch(pattern)
    }

    const grayOut = project([node('noise', 'noise'), node('decompose', 'decompose-material')])
    expect(
      checkNewConnection(
        grayOut,
        { nodeId: 'noise', portId: 'out' },
        { nodeId: 'decompose', portId: 'material' },
      ),
    ).toMatch(/Cannot connect gray output/)
  })

  it('validates Compose Material required Base Color and allows optional inputs unconnected', () => {
    const missingBase = project([
      node('mat', 'material'),
      node('compose', 'compose-material'),
      node('out', 'material-output'),
    ], [connect('c1', 'mat', 'diffuse', 'out', 'baseColor')])
    const missing = validateProject(missingBase).find(
      (issue) => issue.code === 'missing-required-input' && issue.nodeId === 'compose',
    )
    expect(missing?.message).toContain('Base Color / Diffuse')

    const optionalUnconnected = project(
      [
        node('mat', 'material'),
        node('compose', 'compose-material'),
        node('out', 'material-output'),
      ],
      [
        connect('c1', 'mat', 'diffuse', 'compose', 'baseColor'),
        connect('c2', 'compose', 'material', 'out', 'material'),
      ],
    )
    expect(validateProject(optionalUnconnected)).toEqual([])
  })

  it('validates Decompose Material required material input and Compose to Decompose round trip', () => {
    const missingInput = project([node('decompose', 'decompose-material')])
    expect(
      validateProject(missingInput).some(
        (issue) => issue.code === 'missing-required-input' && issue.nodeId === 'decompose',
      ),
    ).toBe(true)

    const roundTrip = project(
      [
        node('mat', 'material'),
        node('compose', 'compose-material'),
        node('decompose', 'decompose-material'),
        node('out', 'material-output'),
      ],
      [
        connect('c1', 'mat', 'diffuse', 'compose', 'baseColor'),
        connect('c2', 'mat', 'normal', 'compose', 'normal'),
        connect('c3', 'mat', 'roughness', 'compose', 'roughness'),
        connect('c4', 'mat', 'metalness', 'compose', 'metalness'),
        connect('c5', 'mat', 'ao', 'compose', 'ao'),
        connect('c6', 'mat', 'height', 'compose', 'height'),
        connect('c7', 'compose', 'material', 'decompose', 'material'),
        connect('c8', 'decompose', 'diffuse', 'out', 'baseColor'),
      ],
    )
    expect(validateProject(roundTrip)).toEqual([])
  })

  it('accepts a material connection on Material Output, rejects mixing, and keeps direct behavior', () => {
    const materialOnly = project(
      [
        node('mat', 'material'),
        node('compose', 'compose-material'),
        node('out', 'material-output'),
      ],
      [
        connect('c1', 'mat', 'diffuse', 'compose', 'baseColor'),
        connect('c2', 'compose', 'material', 'out', 'material'),
      ],
    )
    expect(validateProject(materialOnly)).toEqual([])

    const mixed = project(
      [
        node('mat', 'material'),
        node('compose', 'compose-material'),
        node('out', 'material-output'),
      ],
      [
        connect('c1', 'mat', 'diffuse', 'compose', 'baseColor'),
        connect('c2', 'compose', 'material', 'out', 'material'),
        connect('c3', 'mat', 'roughness', 'out', 'roughness'),
      ],
    )
    const mixIssue = validateProject(mixed).find(
      (issue) => issue.code === 'material-input-conflict',
    )
    expect(mixIssue?.message).toMatch(/cannot connect both its Material input and individual map inputs/i)
    expect(mixIssue?.nodeId).toBe('out')

    const direct = project(
      [node('mat', 'material'), node('out', 'material-output')],
      [
        connect('c1', 'mat', 'diffuse', 'out', 'baseColor'),
        connect('c2', 'mat', 'roughness', 'out', 'roughness'),
      ],
    )
    expect(validateProject(direct)).toEqual([])
  })

  it('satisfies the Base Color requirement through material while unconnected output still fails', () => {
    const materialConnected = project(
      [
        node('mat', 'material'),
        node('compose', 'compose-material'),
        node('out', 'material-output'),
      ],
      [
        connect('c1', 'mat', 'diffuse', 'compose', 'baseColor'),
        connect('c2', 'compose', 'material', 'out', 'material'),
      ],
    )
    expect(
      validateProject(materialConnected).some((issue) => issue.code === 'missing-required-input'),
    ).toBe(false)

    const unconnected = project(
      [
        node('mat', 'material'),
        node('compose', 'compose-material'),
        node('out', 'material-output'),
      ],
      [connect('c1', 'mat', 'diffuse', 'compose', 'baseColor')],
    )
    expect(
      validateProject(unconnected).some(
        (issue) =>
          issue.code === 'missing-required-input' &&
          issue.nodeId === 'out' &&
          issue.message.includes('Base Color / Diffuse'),
      ),
    ).toBe(true)
  })
})
