import { describe, expect, it } from 'vitest'
import { defaultParams, getNodeDefinition } from '../graph/catalog'
import type { GraphConnection, GraphNode, MaterialProject, ParamValues } from '../graph/types'
import {
  buildSpherePlan,
  resolveSpherePreviewResolution,
  type SpherePlan,
} from './pbrPlan'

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

function expectPlan(result: ReturnType<typeof buildSpherePlan>): SpherePlan {
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error(result.error)
  return result.plan
}

describe('buildSpherePlan', () => {
  it('merges configured PBR map plans and deduplicates shared steps', () => {
    const graph = project(
      [
        node('grad', 'gradient'),
        node('ramp', 'color-ramp'),
        node('base', 'map-output', { map: 'baseColor' }),
        node('rough', 'map-output', { map: 'roughness' }),
      ],
      [
        connect('c1', 'grad', 'out', 'ramp', 'in'),
        connect('c2', 'ramp', 'out', 'base', 'in'),
        connect('c3', 'grad', 'out', 'rough', 'in'),
      ],
    )
    const plan = expectPlan(buildSpherePlan(graph))
    expect(plan.maps).toEqual({
      baseColor: 'ramp:out',
      roughness: 'grad:out',
    })
    expect(plan.steps.map((step) => `${step.nodeType}:${step.nodeId}`)).toEqual([
      'gradient:grad',
      'color-ramp:ramp',
    ])
  })

  it('ignores height-only additional outputs but requires a sphere-shading map', () => {
    const graph = project(
      [
        node('grad', 'gradient'),
        node('base', 'map-output', { map: 'baseColor' }),
        node('height', 'map-output', { map: 'height' }),
      ],
      [
        connect('c1', 'grad', 'out', 'height', 'in'),
      ],
    )
    // BaseColor receives gradient directly, which is type-incompatible and should fail validation.
    const invalid = buildSpherePlan(graph)
    expect(invalid.ok).toBe(false)

    const heightOnly = project(
      [
        node('grad', 'gradient'),
        node('height', 'map-output', { map: 'height' }),
      ],
      [connect('c1', 'grad', 'out', 'height', 'in')],
    )
    const result = buildSpherePlan(heightOnly)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/requires at least one Base Color/)
  })

  it('reports invalid graphs and missing map outputs', () => {
    const empty = buildSpherePlan(project([], []))
    expect(empty.ok).toBe(false)
    if (!empty.ok) expect(empty.error).toMatch(/^Graph validation failed:/)
  })

  it('subtracts height from sphere maps in plan entries', () => {
    const graph = project(
      [
        node('grad', 'gradient'),
        node('ramp', 'color-ramp'),
        node('noise', 'noise'),
        node('base', 'map-output', { map: 'baseColor' }),
        node('height', 'map-output', { map: 'height' }),
      ],
      [
        connect('c1', 'grad', 'out', 'ramp', 'in'),
        connect('c2', 'ramp', 'out', 'base', 'in'),
        connect('c3', 'noise', 'out', 'height', 'in'),
      ],
    )
    const plan = expectPlan(buildSpherePlan(graph))
    expect(Object.keys(plan.maps)).toEqual(['baseColor'])
    expect(plan.steps.map((step) => step.nodeType)).toEqual(['gradient', 'color-ramp'])
  })

  it('uses the project export resolution by default and accepts an explicit resolution', () => {
    const graph = project(
      [
        node('grad', 'gradient'),
        node('ramp', 'color-ramp'),
        node('base', 'map-output', { map: 'baseColor' }),
      ],
      [
        connect('c1', 'grad', 'out', 'ramp', 'in'),
        connect('c2', 'ramp', 'out', 'base', 'in'),
      ],
    )
    expect(expectPlan(buildSpherePlan(graph)).resolution).toBe(2048)
    expect(expectPlan(buildSpherePlan(graph, 1024)).resolution).toBe(1024)
    expect(expectPlan(buildSpherePlan(graph, 1024)).steps[0].resolution).toBe(1024)
  })
})

describe('resolveSpherePreviewResolution', () => {
  it('targets 1k, 2k and 4k when the device limit allows', () => {
    expect(resolveSpherePreviewResolution('1k', 4096)).toEqual({
      ok: true,
      resolution: 1024,
      requested: 1024,
      fallback: false,
    })
    expect(resolveSpherePreviewResolution('2k', 4096)).toEqual({
      ok: true,
      resolution: 2048,
      requested: 2048,
      fallback: false,
    })
    expect(resolveSpherePreviewResolution('4k', 4096)).toEqual({
      ok: true,
      resolution: 4096,
      requested: 4096,
      fallback: false,
    })
  })

  it('falls back to 1024 when the requested size exceeds the device limit', () => {
    expect(resolveSpherePreviewResolution('4k', 2048)).toEqual({
      ok: true,
      resolution: 1024,
      requested: 4096,
      fallback: true,
    })
    expect(resolveSpherePreviewResolution('2k', 1024)).toEqual({
      ok: true,
      resolution: 1024,
      requested: 2048,
      fallback: true,
    })
  })

  it('returns an actionable error when 1024 is unsupported', () => {
    const result = resolveSpherePreviewResolution('2k', 512)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toMatch(/1024x1024/)
    expect(result.error).toMatch(/512x512/)
    expect(result.error).toMatch(/does not fall back to WebGL/)
  })
})
