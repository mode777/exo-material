import { describe, expect, it } from 'vitest'
import { defaultParams, getNodeDefinition } from '../graph/catalog'
import type { GraphConnection, GraphNode, MaterialProject, ParamValues } from '../graph/types'
import { validateProject } from '../graph/validate'
import { NODE_PREVIEW_SIZE, buildNodePreviewPlan } from './nodePreviewPlan'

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

describe('buildNodePreviewPlan', () => {
  it('plans a single-output node from upstream dependencies without a Material Output', () => {
    const graph = project(
      [
        node('noise', 'noise', { scale: 12 }),
        node('ramp', 'color-ramp', { high: '#ff0000' }),
        node('unused', 'checker'),
      ],
      [connect('c1', 'noise', 'out', 'ramp', 'in')],
    )
    const result = buildNodePreviewPlan(graph, 'ramp')
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.error)
    expect(result.resolution).toBe(NODE_PREVIEW_SIZE)
    expect(result.outputs).toEqual([{ portId: 'out', textureKey: 'ramp:out' }])
    expect(result.steps.map((step) => `${step.nodeType}:${step.nodeId}:${step.portId}`)).toEqual([
      'noise:noise:out',
      'color-ramp:ramp:out',
    ])
    expect(result.steps.every((step) => step.resolution === NODE_PREVIEW_SIZE)).toBe(true)
    expect(result.steps[1].params.high).toBe('#ff0000')
  })

  it('shares upstream steps across multiple target outputs in port order', () => {
    const graph = project(
      [node('grad', 'gradient'), node('split', 'channel-split')],
      [connect('c1', 'grad', 'out', 'split', 'in')],
    )
    const result = buildNodePreviewPlan(graph, 'split')
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.error)
    expect(result.outputs).toEqual([
      { portId: 'r', textureKey: 'split:r' },
      { portId: 'g', textureKey: 'split:g' },
      { portId: 'b', textureKey: 'split:b' },
      { portId: 'a', textureKey: 'split:a' },
    ])
    expect(result.steps.map((step) => `${step.nodeId}:${step.portId}`)).toEqual([
      'grad:out',
      'split:r',
      'split:g',
      'split:b',
      'split:a',
    ])
  })

  it('plans all Material Input outputs in catalog order', () => {
    const graph = project([node('mat', 'material', { folder: '/rocks' })])
    const result = buildNodePreviewPlan(graph, 'mat')
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.error)
    expect(result.outputs.map((output) => output.portId)).toEqual([
      'diffuse',
      'normal',
      'roughness',
      'metalness',
      'ao',
      'height',
    ])
    expect(result.steps.map((step) => step.portId)).toEqual([
      'diffuse',
      'normal',
      'roughness',
      'metalness',
      'ao',
      'height',
    ])
    expect(result.steps.every((step) => step.params.folder === '/rocks')).toBe(true)
  })

  it('keeps source path parameters on image source steps without reading the workspace', () => {
    const graph = project([node('img', 'image', { path: '/textures/rock.png' })])
    const result = buildNodePreviewPlan(graph, 'img')
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.error)
    expect(result.outputs).toEqual([{ portId: 'out', textureKey: 'img:out' }])
    expect(result.steps).toHaveLength(1)
    expect(result.steps[0]).toMatchObject({
      nodeId: 'img',
      nodeType: 'image',
      portId: 'out',
      inputs: {},
      params: { path: '/textures/rock.png' },
    })
  })

  it('fails on a missing required input in the target subtree', () => {
    const graph = project([node('blur', 'blur')])
    const result = buildNodePreviewPlan(graph, 'blur')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain('Required input')
  })

  it('fails on a cycle in the reachable subtree', () => {
    const graph = project(
      [node('a', 'blur'), node('b', 'blur')],
      [
        connect('c1', 'a', 'out', 'b', 'in'),
        connect('c2', 'b', 'out', 'a', 'in'),
      ],
    )
    const result = buildNodePreviewPlan(graph, 'a')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain('cycle')
  })

  it('rejects unsupported, unknown, and map output nodes', () => {
    const mystery: GraphNode = { id: 'mystery', type: 'does-not-exist', x: 0, y: 0, params: {} }
    const graph = project([
      node('out', 'material-output'),
      mystery,
      node('blur', 'blur'),
    ])
    const output = buildNodePreviewPlan(graph, 'out')
    expect(output.ok).toBe(false)
    const unknown = buildNodePreviewPlan(graph, 'mystery')
    expect(unknown.ok).toBe(false)
    const missing = buildNodePreviewPlan(graph, 'nope')
    expect(missing.ok).toBe(false)
    if (!missing.ok) expect(missing.error).toContain('does not exist')
  })

  it('rejects an unknown node in an upstream path', () => {
    const mystery: GraphNode = { id: 'mystery', type: 'does-not-exist', x: 0, y: 0, params: {} }
    const graph = project(
      [mystery, node('blur', 'blur')],
      [connect('c1', 'mystery', 'out', 'blur', 'in')],
    )
    const result = buildNodePreviewPlan(graph, 'blur')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain('Unknown node type')
  })

  it('ignores unrelated graph errors and validation failures for a valid node', () => {
    const mystery: GraphNode = { id: 'mystery', type: 'does-not-exist', x: 0, y: 0, params: {} }
    const graph = project(
      [
        node('noise', 'noise'),
        node('unconnected', 'blur'),
        mystery,
      ],
      [],
    )
    expect(validateProject(graph).some((issue) => issue.severity === 'error')).toBe(true)
    const result = buildNodePreviewPlan(graph, 'noise')
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.error)
    expect(result.steps.map((step) => step.nodeId)).toEqual(['noise'])
  })

  it('supplies null for an unconnected optional input', () => {
    const graph = project(
      [node('grad', 'gradient'), node('math', 'math')],
      [connect('c1', 'grad', 'out', 'math', 'a')],
    )
    const result = buildNodePreviewPlan(graph, 'math')
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.error)
    expect(result.steps.find((step) => step.nodeId === 'math')?.inputs).toEqual({
      a: 'grad:out',
      b: null,
    })
  })

  it('round-trips Compose Material to Decompose Material preserving all six channels', () => {
    const graph = project(
      [
        node('mat', 'material'),
        node('compose', 'compose-material'),
        node('decompose', 'decompose-material'),
      ],
      [
        connect('c1', 'mat', 'diffuse', 'compose', 'baseColor'),
        connect('c2', 'mat', 'normal', 'compose', 'normal'),
        connect('c3', 'mat', 'roughness', 'compose', 'roughness'),
        connect('c4', 'mat', 'metalness', 'compose', 'metalness'),
        connect('c5', 'mat', 'ao', 'compose', 'ao'),
        connect('c6', 'mat', 'height', 'compose', 'height'),
        connect('c7', 'compose', 'material', 'decompose', 'material'),
      ],
    )
    const result = buildNodePreviewPlan(graph, 'decompose')
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.error)
    expect(result.outputs).toEqual([
      { portId: 'diffuse', textureKey: 'mat:diffuse' },
      { portId: 'normal', textureKey: 'mat:normal' },
      { portId: 'roughness', textureKey: 'mat:roughness' },
      { portId: 'metalness', textureKey: 'mat:metalness' },
      { portId: 'ao', textureKey: 'mat:ao' },
      { portId: 'height', textureKey: 'mat:height' },
    ])
    expect(result.steps.map((step) => `${step.nodeId}:${step.portId}`)).toEqual([
      'mat:diffuse',
      'mat:normal',
      'mat:roughness',
      'mat:metalness',
      'mat:ao',
      'mat:height',
    ])
  })

  it('reports an actionable error when Decompose Material consumes a missing channel', () => {
    const graph = project(
      [node('mat', 'material'), node('compose', 'compose-material'), node('decompose', 'decompose-material')],
      [
        connect('c1', 'mat', 'diffuse', 'compose', 'baseColor'),
        connect('c2', 'compose', 'material', 'decompose', 'material'),
      ],
    )
    const result = buildNodePreviewPlan(graph, 'decompose')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/Missing material channel "normal"/)
  })

  it('plans Mix previews for Color, Float and Normal data types with Factor bindings', () => {
    const colorGraph = project(
      [node('mat', 'material'), node('mix', 'mix')],
      [
        connect('c1', 'mat', 'diffuse', 'mix', 'a'),
        connect('c2', 'mat', 'diffuse', 'mix', 'b'),
      ],
    )
    const color = buildNodePreviewPlan(colorGraph, 'mix')
    expect(color.ok).toBe(true)
    if (!color.ok) throw new Error(color.error)
    expect(color.outputs).toEqual([{ portId: 'out', textureKey: 'mix:out' }])
    expect(color.steps.find((step) => step.nodeId === 'mix')?.inputs).toEqual({
      a: 'mat:diffuse',
      b: 'mat:diffuse',
      factor: null,
    })

    const normalGraph = project(
      [node('mat', 'material'), node('mix', 'mix', { dataType: 'normal' })],
      [
        connect('c1', 'mat', 'normal', 'mix', 'a'),
        connect('c2', 'mat', 'normal', 'mix', 'b'),
        connect('c3', 'mat', 'roughness', 'mix', 'factor'),
      ],
    )
    const normal = buildNodePreviewPlan(normalGraph, 'mix')
    expect(normal.ok).toBe(true)
    if (!normal.ok) throw new Error(normal.error)
    expect(normal.outputs).toEqual([{ portId: 'out', textureKey: 'mix:out' }])
    const normalStep = normal.steps.find((step) => step.nodeId === 'mix')
    expect(normalStep?.params.dataType).toBe('normal')
    expect(normalStep?.inputs).toEqual({
      a: 'mat:normal',
      b: 'mat:normal',
      factor: 'mat:roughness',
    })

    const grayGraph = project(
      [node('mat', 'material'), node('mix', 'mix', { dataType: 'gray' })],
      [
        connect('c1', 'mat', 'roughness', 'mix', 'a'),
        connect('c2', 'mat', 'metalness', 'mix', 'b'),
      ],
    )
    const gray = buildNodePreviewPlan(grayGraph, 'mix')
    expect(gray.ok).toBe(true)
    if (!gray.ok) throw new Error(gray.error)
    expect(gray.outputs).toEqual([{ portId: 'out', textureKey: 'mix:out' }])
  })

  it('does not offer a texture preview for Compose Material', () => {
    const graph = project([node('compose', 'compose-material')])
    const result = buildNodePreviewPlan(graph, 'compose')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain('has no texture output to preview')
  })

  it('keeps the Material Input composite preview to its six map outputs', () => {
    const graph = project([node('mat', 'material', { folder: '/rocks' })])
    const result = buildNodePreviewPlan(graph, 'mat')
    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.error)
    expect(result.outputs.map((output) => output.portId)).toEqual([
      'diffuse',
      'normal',
      'roughness',
      'metalness',
      'ao',
      'height',
    ])
  })
})
