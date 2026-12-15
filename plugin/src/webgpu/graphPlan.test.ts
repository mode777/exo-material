import { describe, expect, it } from 'vitest'
import { defaultParams, getNodeDefinition } from '../graph/catalog'
import type { GraphConnection, GraphNode, MaterialProject, ParamValues } from '../graph/types'
import {
  PREVIEW_SIZE,
  buildPreviewPlan,
  getPreviewMapOutputs,
  type PreviewPlan,
} from './graphPlan'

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

function project(nodes: GraphNode[], connections: GraphConnection[]): MaterialProject {
  return {
    schemaVersion: 1,
    nodes,
    connections,
    exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
  }
}

function expectPlan(result: ReturnType<typeof buildPreviewPlan>): PreviewPlan {
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error(result.error)
  return result.plan
}

describe('buildPreviewPlan', () => {
  it('orders procedural steps for the selected map output', () => {
    const graph = project(
      [
        node('noise', 'noise', { scale: 12 }),
        node('ramp', 'color-ramp', { low: '#000000', high: '#ffffff' }),
        node('out', 'map-output', { map: 'baseColor' }),
        node('unused', 'checker'),
      ],
      [
        connect('c1', 'noise', 'out', 'ramp', 'in'),
        connect('c2', 'ramp', 'out', 'out', 'in'),
      ],
    )
    const plan = expectPlan(buildPreviewPlan(graph, 'out'))
    expect(plan).toMatchObject({
      outputNodeId: 'out',
      map: 'baseColor',
      outputTextureKey: 'ramp:out',
      resolution: PREVIEW_SIZE,
    })
    expect(plan.steps.map((step) => `${step.nodeType}:${step.nodeId}:${step.portId}`)).toEqual([
      'noise:noise:out',
      'color-ramp:ramp:out',
    ])
    expect(plan.steps[0].inputs).toEqual({})
    expect(plan.steps[0].params.scale).toBe(12)
    expect(plan.steps[1].inputs).toEqual({ in: 'noise:out' })
  })

  it('evaluates only required channel-split outputs and supplies optional fallbacks', () => {
    const graph = project(
      [
        node('grad', 'gradient'),
        node('ramp', 'color-ramp'),
        node('split', 'channel-split'),
        node('merge', 'channel-merge'),
        node('out', 'map-output', { map: 'baseColor' }),
      ],
      [
        connect('c1', 'grad', 'out', 'ramp', 'in'),
        connect('c2', 'ramp', 'out', 'split', 'in'),
        connect('c3', 'split', 'r', 'merge', 'r'),
        connect('c4', 'split', 'g', 'merge', 'g'),
        connect('c5', 'split', 'b', 'merge', 'b'),
        connect('c6', 'merge', 'out', 'out', 'in'),
      ],
    )
    const plan = expectPlan(buildPreviewPlan(graph, 'out'))
    const keys = plan.steps.map((step) => `${step.nodeType}:${step.portId}`)
    expect(keys).toContain('channel-split:r')
    expect(keys).toContain('channel-split:g')
    expect(keys).toContain('channel-split:b')
    expect(keys).not.toContain('channel-split:a')
    const mergeStep = plan.steps.find((step) => step.nodeType === 'channel-merge')
    expect(mergeStep?.inputs).toEqual({
      r: 'split:r',
      g: 'split:g',
      b: 'split:b',
      a: null,
    })
  })

  it('supplies a null fallback for an unconnected optional math input', () => {
    const graph = project(
      [
        node('grad', 'gradient'),
        node('math', 'math'),
        node('out', 'map-output', { map: 'roughness' }),
      ],
      [
        connect('c1', 'grad', 'out', 'math', 'a'),
        connect('c2', 'math', 'out', 'out', 'in'),
      ],
    )
    const plan = expectPlan(buildPreviewPlan(graph, 'out'))
    const mathStep = plan.steps.find((step) => step.nodeType === 'math')
    expect(mathStep?.inputs).toEqual({ a: 'grad:out', b: null })
  })

  it('selects maps independently for multiple map outputs', () => {
    const graph = project(
      [
        node('grad', 'gradient'),
        node('noise', 'noise'),
        node('rough', 'map-output', { map: 'roughness' }),
        node('height', 'map-output', { map: 'height' }),
      ],
      [
        connect('c1', 'grad', 'out', 'rough', 'in'),
        connect('c2', 'noise', 'out', 'height', 'in'),
      ],
    )
    const rough = expectPlan(buildPreviewPlan(graph, 'rough'))
    expect(rough.steps.map((step) => step.nodeId)).toEqual(['grad'])
    expect(rough.steps[0].portId).toBe('out')
    const height = expectPlan(buildPreviewPlan(graph, 'height'))
    expect(height.steps.map((step) => step.nodeId)).toEqual(['noise'])
    expect(height.outputTextureKey).toBe('noise:out')
  })

  it('lists preview map output options', () => {
    const graph = project(
      [
        node('out1', 'map-output', { map: 'baseColor' }),
        node('out2', 'map-output', { map: 'normal' }),
        node('noise', 'noise'),
      ],
      [],
    )
    expect(getPreviewMapOutputs(graph)).toEqual([
      { nodeId: 'out1', map: 'baseColor', label: 'Base Color / Diffuse (out1)' },
      { nodeId: 'out2', map: 'normal', label: 'Normal (OpenGL) (out2)' },
    ])
  })

  it('reports validation errors before planning', () => {
    const invalid = project([node('out', 'map-output', { map: 'baseColor' })], [])
    const result = buildPreviewPlan(invalid, 'out')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/^Graph validation failed:/)
  })

  it('reports missing or non-map output nodes', () => {
    const graph = project(
      [
        node('grad', 'gradient'),
        node('ramp', 'color-ramp'),
        node('out', 'map-output', { map: 'baseColor' }),
      ],
      [
        connect('c1', 'grad', 'out', 'ramp', 'in'),
        connect('c2', 'ramp', 'out', 'out', 'in'),
      ],
    )
    const missing = buildPreviewPlan(graph, 'nope')
    expect(missing.ok).toBe(false)
    if (!missing.ok) expect(missing.error).toContain('was not found')

    const wrong = buildPreviewPlan(graph, 'grad')
    expect(wrong.ok).toBe(false)
    if (!wrong.ok) expect(wrong.error).toContain('is not a Map Output node')
  })

  it('accepts image and material source steps', () => {
    const materialGraph = project(
      [
        node('mat', 'material', { folder: '/PolyHaven/rock_face_03' }),
        node('out', 'map-output', { map: 'baseColor' }),
      ],
      [connect('c1', 'mat', 'diffuse', 'out', 'in')],
    )
    const material = expectPlan(buildPreviewPlan(materialGraph, 'out'))
    expect(material.steps).toHaveLength(1)
    expect(material.steps[0]).toMatchObject({
      nodeId: 'mat',
      nodeType: 'material',
      portId: 'diffuse',
      inputs: {},
      params: { folder: '/PolyHaven/rock_face_03' },
    })
    expect(material.outputTextureKey).toBe('mat:diffuse')

    const imageGraph = project(
      [
        node('img', 'image', { path: '/textures/rock.png' }),
        node('out', 'map-output', { map: 'baseColor' }),
      ],
      [connect('c1', 'img', 'out', 'out', 'in')],
    )
    const image = expectPlan(buildPreviewPlan(imageGraph, 'out'))
    expect(image.steps).toHaveLength(1)
    expect(image.steps[0]).toMatchObject({
      nodeId: 'img',
      nodeType: 'image',
      portId: 'out',
      inputs: {},
      params: { path: '/textures/rock.png' },
    })
    expect(image.outputTextureKey).toBe('img:out')
  })
})
