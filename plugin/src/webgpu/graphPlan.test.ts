import { describe, expect, it } from 'vitest'
import { defaultParams, getNodeDefinition } from '../graph/catalog'
import type { GraphConnection, GraphNode, MaterialProject, ParamValues } from '../graph/types'
import {
  PREVIEW_SIZE,
  buildPreviewPlan,
  getPreviewMapOutputs,
  type PreviewPlan,
} from './graphPlan'
import { generateNodeShader } from './shaderGen'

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
  it('orders procedural steps for the selected map key', () => {
    const graph = project(
      [
        node('noise', 'noise', { scale: 12 }),
        node('ramp', 'color-ramp', { low: '#000000', high: '#ffffff' }),
        node('out', 'material-output'),
        node('unused', 'checker'),
      ],
      [
        connect('c1', 'noise', 'out', 'ramp', 'in'),
        connect('c2', 'ramp', 'out', 'out', 'baseColor'),
      ],
    )
    const plan = expectPlan(buildPreviewPlan(graph, 'baseColor'))
    expect(plan).toMatchObject({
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
        node('out', 'material-output'),
      ],
      [
        connect('c1', 'grad', 'out', 'ramp', 'in'),
        connect('c2', 'ramp', 'out', 'split', 'in'),
        connect('c3', 'split', 'r', 'merge', 'r'),
        connect('c4', 'split', 'g', 'merge', 'g'),
        connect('c5', 'split', 'b', 'merge', 'b'),
        connect('c6', 'merge', 'out', 'out', 'baseColor'),
      ],
    )
    const plan = expectPlan(buildPreviewPlan(graph, 'baseColor'))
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
        node('mat', 'material'),
        node('grad', 'gradient'),
        node('math', 'math'),
        node('out', 'material-output'),
      ],
      [
        connect('c1', 'mat', 'diffuse', 'out', 'baseColor'),
        connect('c2', 'grad', 'out', 'math', 'a'),
        connect('c3', 'math', 'out', 'out', 'roughness'),
      ],
    )
    const plan = expectPlan(buildPreviewPlan(graph, 'roughness'))
    const mathStep = plan.steps.find((step) => step.nodeType === 'math')
    expect(mathStep?.inputs).toEqual({ a: 'grad:out', b: null })
  })

  it('selects maps independently on one Material Output node', () => {
    const graph = project(
      [
        node('mat', 'material'),
        node('grad', 'gradient'),
        node('noise', 'noise'),
        node('out', 'material-output'),
      ],
      [
        connect('c0', 'mat', 'diffuse', 'out', 'baseColor'),
        connect('c1', 'grad', 'out', 'out', 'roughness'),
        connect('c2', 'noise', 'out', 'out', 'height'),
      ],
    )
    const base = expectPlan(buildPreviewPlan(graph, 'baseColor'))
    expect(base.steps.map((step) => step.nodeId)).toEqual(['mat'])
    const rough = expectPlan(buildPreviewPlan(graph, 'roughness'))
    expect(rough.steps.map((step) => step.nodeId)).toEqual(['grad'])
    expect(rough.steps[0].portId).toBe('out')
    const height = expectPlan(buildPreviewPlan(graph, 'height'))
    expect(height.steps.map((step) => step.nodeId)).toEqual(['noise'])
    expect(height.outputTextureKey).toBe('noise:out')
  })

  it('lists connected Material Output maps in PBR order', () => {
    const graph = project(
      [
        node('mat', 'material'),
        node('out', 'material-output'),
        node('noise', 'noise'),
      ],
      [
        connect('c1', 'mat', 'diffuse', 'out', 'baseColor'),
        connect('c2', 'noise', 'out', 'out', 'roughness'),
        connect('c3', 'mat', 'normal', 'out', 'normal'),
      ],
    )
    expect(getPreviewMapOutputs(graph)).toEqual([
      { map: 'baseColor', label: 'Base Color / Diffuse' },
      { map: 'normal', label: 'Normal (OpenGL)' },
      { map: 'roughness', label: 'Roughness' },
    ])
  })

  it('builds default-only plans for unconnected optional maps', () => {
    const graph = project(
      [node('mat', 'material'), node('out', 'material-output')],
      [connect('c1', 'mat', 'diffuse', 'out', 'baseColor')],
    )
    const plan = expectPlan(buildPreviewPlan(graph, 'height'))
    expect(plan).toEqual({
      map: 'height',
      outputTextureKey: null,
      resolution: PREVIEW_SIZE,
      steps: [],
    })
    expect(getPreviewMapOutputs(graph)).toEqual([
      { map: 'baseColor', label: 'Base Color / Diffuse' },
    ])
  })

  it('accepts mixed procedural, material and image source steps', () => {
    const graph = project(
      [
        node('mat', 'material', { folder: '/PolyHaven/rock_face_03' }),
        node('noise', 'noise'),
        node('out', 'material-output'),
      ],
      [
        connect('c1', 'mat', 'diffuse', 'out', 'baseColor'),
        connect('c2', 'mat', 'normal', 'out', 'normal'),
        connect('c3', 'noise', 'out', 'out', 'roughness'),
      ],
    )
    const base = expectPlan(buildPreviewPlan(graph, 'baseColor'))
    expect(base.steps).toHaveLength(1)
    expect(base.steps[0]).toMatchObject({
      nodeId: 'mat',
      nodeType: 'material',
      portId: 'diffuse',
      inputs: {},
      params: { folder: '/PolyHaven/rock_face_03' },
    })
    expect(base.outputTextureKey).toBe('mat:diffuse')

    const normal = expectPlan(buildPreviewPlan(graph, 'normal'))
    expect(normal.outputTextureKey).toBe('mat:normal')

    const roughness = expectPlan(buildPreviewPlan(graph, 'roughness'))
    expect(roughness.outputTextureKey).toBe('noise:out')

    const imageGraph = project(
      [
        node('img', 'image', { path: '/textures/rock.png' }),
        node('out', 'material-output'),
      ],
      [connect('c1', 'img', 'out', 'out', 'baseColor')],
    )
    const image = expectPlan(buildPreviewPlan(imageGraph, 'baseColor'))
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

  it('reports validation failures before planning', () => {
    const invalid = project([node('out', 'material-output')], [])
    const result = buildPreviewPlan(invalid, 'baseColor')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/^Graph validation failed:/)
  })

  it('plans Mix normal mode from normal inputs with a gray factor into Material Output', () => {
    const graph = project(
      [
        node('mat', 'material', { folder: '/PolyHaven/rock_face_03' }),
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
    const plan = expectPlan(buildPreviewPlan(graph, 'normal'))
    expect(plan.steps.map((step) => step.nodeType)).toContain('mix')
    const blendStep = plan.steps.find((step) => step.nodeType === 'mix')
    if (!blendStep) throw new Error('Missing mix step')
    expect(blendStep.params.dataType).toBe('normal')
    expect(blendStep.inputs).toEqual({
      a: 'mat:normal',
      b: 'mat:normal',
      factor: 'mat:roughness',
    })
    const shader = generateNodeShader(blendStep)
    expect(shader.inputs).toEqual([
      { portId: 'a', textureKey: 'mat:normal' },
      { portId: 'b', textureKey: 'mat:normal' },
      { portId: 'factor', textureKey: 'mat:roughness' },
    ])
    expect(shader.code).toContain('@binding(2) var tex0: texture_2d<f32>;')
    expect(shader.code).toContain('@binding(3) var tex1: texture_2d<f32>;')
    expect(shader.code).toContain('@binding(4) var tex2: texture_2d<f32>;')
    expect(shader.code).toContain('textureSampleLevel(tex2, samp, uv, 0.0).r')
  })

  it('plans Mix color mode into baseColor and records an unconnected Factor as null', () => {
    const graph = project(
      [
        node('mat', 'material'),
        node('blend', 'mix'),
        node('out', 'material-output'),
      ],
      [
        connect('c1', 'mat', 'diffuse', 'blend', 'a'),
        connect('c2', 'mat', 'diffuse', 'blend', 'b'),
        connect('c3', 'blend', 'out', 'out', 'baseColor'),
      ],
    )
    const plan = expectPlan(buildPreviewPlan(graph, 'baseColor'))
    const blendStep = plan.steps.find((step) => step.nodeType === 'mix')
    if (!blendStep) throw new Error('Missing mix step')
    expect(blendStep.params.dataType).toBe('color')
    expect(blendStep.inputs).toEqual({
      a: 'mat:diffuse',
      b: 'mat:diffuse',
      factor: null,
    })
    const shader = generateNodeShader(blendStep)
    expect(shader.inputs).toEqual([
      { portId: 'a', textureKey: 'mat:diffuse' },
      { portId: 'b', textureKey: 'mat:diffuse' },
      { portId: 'factor', textureKey: null },
    ])
    expect(shader.code).toContain('let factor = 0.5;')
    expect(shader.code).not.toContain('textureSampleLevel(tex2')
  })
})

describe('buildPreviewPlan with material connections', () => {
  const channelConnections = [
    ['baseColor', 'diffuse'],
    ['normal', 'normal'],
    ['roughness', 'roughness'],
    ['metalness', 'metalness'],
    ['ao', 'ao'],
    ['height', 'height'],
  ] as const

  function materialProject(channels: readonly (readonly [string, string])[] = channelConnections) {
    return project(
      [
        node('mat', 'material'),
        node('compose', 'compose-material'),
        node('out', 'material-output'),
      ],
      [
        ...channels.map(([inputPort, matPort], index) =>
          connect(`c${index + 1}`, 'mat', matPort, 'compose', inputPort),
        ),
        connect('cm', 'compose', 'material', 'out', 'material'),
      ],
    )
  }

  it('resolves all six Material Output slots from a material connection', () => {
    const graph = materialProject()
    for (const [map, matPort] of channelConnections) {
      const plan = expectPlan(buildPreviewPlan(graph, map))
      expect(plan.outputTextureKey).toBe(`mat:${matPort}`)
      expect(plan.steps.map((step) => `${step.nodeId}:${step.portId}`)).toEqual([
        `mat:${matPort}`,
      ])
    }
  })

  it('uses defaults for missing optional material channels and lists material-supplied preview maps', () => {
    const graph = materialProject([['baseColor', 'diffuse']])
    expect(getPreviewMapOutputs(graph)).toEqual([
      { map: 'baseColor', label: 'Base Color / Diffuse' },
    ])
    for (const map of ['normal', 'roughness', 'metalness', 'ao', 'height']) {
      expect(expectPlan(buildPreviewPlan(graph, map))).toEqual({
        map,
        outputTextureKey: null,
        resolution: PREVIEW_SIZE,
        steps: [],
      })
    }
    const allMaps = materialProject()
    expect(getPreviewMapOutputs(allMaps)).toEqual([
      { map: 'baseColor', label: 'Base Color / Diffuse' },
      { map: 'normal', label: 'Normal (OpenGL)' },
      { map: 'roughness', label: 'Roughness' },
      { map: 'metalness', label: 'Metalness' },
      { map: 'ao', label: 'AO' },
      { map: 'height', label: 'Height / Displacement' },
    ])
  })

  it('reports a missing Base Color map for material-connected output', () => {
    const graph = materialProject([])
    const result = buildPreviewPlan(graph, 'baseColor')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/Base Color/)
  })

  it('reports an actionable error when consuming a missing Decompose Material channel', () => {
    const graph = project(
      [
        node('mat', 'material'),
        node('compose', 'compose-material'),
        node('decompose', 'decompose-material'),
        node('out', 'material-output'),
      ],
      [
        connect('c1', 'mat', 'diffuse', 'compose', 'baseColor'),
        connect('c2', 'compose', 'material', 'decompose', 'material'),
        connect('c3', 'mat', 'diffuse', 'out', 'baseColor'),
        connect('c4', 'decompose', 'height', 'out', 'height'),
      ],
    )
    const result = buildPreviewPlan(graph, 'height')
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error).toMatch(/Missing material channel "height"/)
    }
  })
})
