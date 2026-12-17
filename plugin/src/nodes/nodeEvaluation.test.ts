import { afterEach, describe, expect, it } from 'vitest'
import {
  createNodeRegistry,
  getActiveNodeRegistry,
  replaceNodeRegistry,
  type NodeRegistry,
} from '../framework/nodeRegistry'
import { defaultParams, getNodeDefinition } from '../graph/catalog'
import type { MaterialProject } from '../graph/types'
import { buildPreviewPlan } from '../webgpu/graphPlan'
import { buildNodePreviewPlan } from '../webgpu/nodePreviewPlan'
import { generateNodeShader, packUniforms } from '../webgpu/shaderGen'

let previous: NodeRegistry | null = null

function installRegistry(): NodeRegistry {
  previous = replaceNodeRegistry(createNodeRegistry())
  const active = getActiveNodeRegistry()
  active.registerNode({
    definition: {
      type: 'test-output',
      label: 'Test Output',
      category: 'output',
      description: 'Output capability for evaluation tests.',
      inputs: [{ id: 'baseColor', label: 'Base Color', kind: 'gray' }],
      outputs: [],
      params: [],
      outputNode: {
        singleton: true,
        defaultOnBlank: { x: 0, y: 0 },
        missingCode: 'missing-test-output',
        duplicateCode: 'duplicate-test-output',
      },
    },
  })
  active.registerNode({
    definition: {
      type: 'test-shader',
      label: 'Test Shader',
      category: 'generator',
      description: 'Custom shader hook node.',
      inputs: [],
      outputs: [{ id: 'out', label: 'Output', kind: 'gray' }],
      params: [{ key: 'value', label: 'Value', type: 'number', defaultValue: 7 }],
    },
    shader: ({ params }) => {
      const uniforms = new Float32Array(16)
      uniforms[0] = typeof params.value === 'number' ? params.value : 0
      return {
        uniforms,
        fragmentBody: `
@fragment
fn fs(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let v = params.p0.x;
  return vec4<f32>(v, v, v, 1.0);
}`,
      }
    },
  })
  active.registerNode({
    definition: {
      type: 'test-no-eval',
      label: 'No Eval',
      category: 'generator',
      description: 'Registered node without an evaluation hook.',
      inputs: [],
      outputs: [{ id: 'out', label: 'Output', kind: 'gray' }],
      params: [],
    },
  })
  return active
}

function nodeParams(type: string) {
  const definition = getNodeDefinition(type)
  if (!definition) throw new Error(`Unknown node type ${type}`)
  return defaultParams(definition)
}

afterEach(() => {
  if (previous) replaceNodeRegistry(previous)
  previous = null
})

describe('node-owned evaluation dispatch', () => {
  it('plans and generates shaders through a custom registered shader hook', () => {
    installRegistry()
    const project: MaterialProject = {
      schemaVersion: 1,
      nodes: [
        {
          id: 'custom',
          type: 'test-shader',
          x: 0,
          y: 0,
          params: { ...nodeParams('test-shader'), value: 42 },
        },
        { id: 'out', type: 'test-output', x: 300, y: 0, params: nodeParams('test-output') },
      ],
      connections: [
        {
          id: 'c1',
          from: { nodeId: 'custom', portId: 'out' },
          to: { nodeId: 'out', portId: 'baseColor' },
        },
      ],
      exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
    }

    const preview = buildPreviewPlan(project, 'baseColor')
    expect(preview.ok).toBe(true)
    if (!preview.ok) throw new Error(preview.error)
    expect(preview.plan.steps.map((step) => step.nodeType)).toEqual(['test-shader'])

    const generated = generateNodeShader(preview.plan.steps[0])
    expect(generated.code).toContain('let v = params.p0.x;')
    expect(generated.uniforms[0]).toBe(42)
    expect(packUniforms(preview.plan.steps[0])[0]).toBe(42)

    const nodePreview = buildNodePreviewPlan(project, 'custom')
    expect(nodePreview.ok).toBe(true)
    if (nodePreview.ok) {
      expect(nodePreview.steps.map((step) => step.nodeType)).toEqual(['test-shader'])
    }
  })

  it('reports the existing unsupported-node error for a registration without an evaluation hook', () => {
    installRegistry()
    const project: MaterialProject = {
      schemaVersion: 1,
      nodes: [
        {
          id: 'idle',
          type: 'test-no-eval',
          x: 0,
          y: 0,
          params: nodeParams('test-no-eval'),
        },
      ],
      connections: [],
      exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
    }
    const result = buildNodePreviewPlan(project, 'idle')
    expect(result).toEqual({
      ok: false,
      error: 'Node "idle" (No Eval) is not supported by the preview renderer.',
    })
  })
})
