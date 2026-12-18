import { describe, expect, it, vi } from 'vitest'
import { defaultParams, getNodeDefinition } from '../graph/catalog'
import type { ParamValues } from '../graph/types'
import { createNodeRegistry, registerNode, replaceNodeRegistry } from '../framework/nodeRegistry'
import type { PreviewStep } from './graphPlan'
import {
  PREVIEW_NODE_TYPES,
  createNodeShaderPipelineLayout,
  generateNodeShader,
  generateSourceShader,
  nodeShaderBindGroupLayoutEntries,
  packUniforms,
} from './shaderGen'

const globals = globalThis as unknown as Record<string, unknown>
globals.GPUShaderStage = { VERTEX: 1, FRAGMENT: 2, COMPUTE: 4 }

function step(
  nodeType: string,
  params: Partial<ParamValues> = {},
  inputs: Record<string, string | null> = {},
  portId?: string,
): PreviewStep {
  const definition = getNodeDefinition(nodeType)
  if (!definition) throw new Error(`Unknown node type ${nodeType}`)
  const merged = defaultParams(definition)
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) merged[key] = value
  }
  const resolvedInputs: Record<string, string | null> = {}
  for (const port of definition.inputs) {
    resolvedInputs[port.id] = inputs[port.id] ?? null
  }
  return {
    nodeId: 'n1',
    nodeType,
    portId: portId ?? definition.outputs[0]?.id ?? 'out',
    inputs: resolvedInputs,
    resolution: 256,
    params: merged,
  }
}

describe('shader generation', () => {
  it('generates valid-looking WGSL for every supported node type', () => {
    for (const nodeType of PREVIEW_NODE_TYPES) {
      const generated = generateNodeShader(step(nodeType))
      expect(generated.code).toContain('struct Params')
      expect(generated.code).toContain('@group(0) @binding(0) var<uniform> params: Params;')
      expect(generated.code).toContain('@vertex')
      expect(generated.code).toContain('fn vs(')
      expect(generated.code).toContain('@fragment')
      expect(generated.code).toContain('fn fs(')
      expect(generated.uniforms).toHaveLength(16)
    }
  })

  it('declares input textures in definition order and optional null bindings', () => {
    const mix = generateNodeShader(
      step('mix', {}, { a: 'a:out', b: 'b:out', factor: 'f:out' }),
    )
    expect(mix.inputs).toEqual([
      { portId: 'a', textureKey: 'a:out' },
      { portId: 'b', textureKey: 'b:out' },
      { portId: 'factor', textureKey: 'f:out' },
    ])
    expect(mix.code).toContain('@binding(1) var samp: sampler;')
    expect(mix.code).toContain('@binding(2) var tex0: texture_2d<f32>;')
    expect(mix.code).toContain('@binding(4) var tex2: texture_2d<f32>;')

    const math = generateNodeShader(step('math', {}, { a: 'g:out', b: null }))
    expect(math.inputs).toEqual([
      { portId: 'a', textureKey: 'g:out' },
      { portId: 'b', textureKey: null },
    ])
  })

  it('builds explicit fragment-visible layout entries for uniform, sampler, and every declared input', () => {
    expect(nodeShaderBindGroupLayoutEntries(0)).toEqual([
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
    ])
    expect(nodeShaderBindGroupLayoutEntries(3)).toEqual([
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
    ])

    const unconnectedFactor = generateNodeShader(
      step('mix', { dataType: 'color' }, { a: 'a:out', b: 'b:out', factor: null }),
    )
    expect(unconnectedFactor.code).not.toContain('textureSampleLevel(tex2')
    expect(
      nodeShaderBindGroupLayoutEntries(unconnectedFactor.inputs.length).map((entry) => entry.binding),
    ).toEqual([0, 1, 2, 3, 4])

    const split = generateNodeShader(step('channel-split', {}, { in: 'c:out' }, 'r'))
    expect(
      nodeShaderBindGroupLayoutEntries(split.inputs.length).map((entry) => entry.binding),
    ).toEqual([0, 1, 2])
  })

  it('creates a pipeline layout from the shared bind group layout entries', () => {
    const bindGroupLayout = { __kind: 'bindGroupLayout' }
    const pipelineLayout = { __kind: 'pipelineLayout' }
    const createBindGroupLayout = vi.fn(() => bindGroupLayout)
    const createPipelineLayout = vi.fn(() => pipelineLayout)
    const device = { createBindGroupLayout, createPipelineLayout } as unknown as GPUDevice

    const layout = createNodeShaderPipelineLayout(device, 3)
    expect(layout).toBe(pipelineLayout)
    expect(createBindGroupLayout).toHaveBeenCalledWith({
      label: 'node-shader-bind-group-layout',
      entries: nodeShaderBindGroupLayoutEntries(3),
    })
    expect(createPipelineLayout).toHaveBeenCalledWith({
      label: 'node-shader-pipeline-layout',
      bindGroupLayouts: [bindGroupLayout],
    })
  })

  it('packs generator parameters and shader helpers', () => {
    const noise = generateNodeShader(step('noise', { scale: 12, octaves: 5, seed: 3 }))
    expect([...noise.uniforms.slice(0, 4)]).toEqual([12, 5, 3, 0])
    expect(noise.code).toContain('fn value_noise')
    expect(noise.code).toContain('fn fbm')
    expect(noise.code).not.toContain('var samp: sampler')

    const voronoi = generateNodeShader(step('voronoi', { scale: 6, seed: 2 }))
    expect([...voronoi.uniforms.slice(0, 2)]).toEqual([6, 2])
    expect(voronoi.code).toContain('fn voronoi')
    expect(voronoi.code).toContain('fn hash22')

    const gradient = generateNodeShader(step('gradient', { angle: 180, scale: 2 }))
    expect(gradient.uniforms[0]).toBeCloseTo(Math.PI)
    expect(gradient.uniforms[1]).toBe(2)
    expect(gradient.code).toContain('cos(params.p0.x)')

    const checker = generateNodeShader(step('checker', { scale: 10 }))
    expect(checker.uniforms[0]).toBe(10)
    expect(checker.code).toContain('cell % 2')
  })

  it('packs uniform values for processing nodes', () => {
    const blur = generateNodeShader(step('blur', { radius: 3 }, { in: 'a:out' }))
    expect(blur.uniforms[0]).toBe(3)
    expect(blur.uniforms[1]).toBeCloseTo(1 / 256)
    expect(blur.uniforms[2]).toBeCloseTo(1 / 256)
    expect(blur.code).toContain('textureSampleLevel(tex0, samp')

    const mix = generateNodeShader(
      step(
        'mix',
        { dataType: 'color', blendType: 'multiply', clampResult: 'on' },
        { a: 'a:out', b: 'b:out', factor: 'f:out' },
      ),
    )
    expect(mix.uniforms).toHaveLength(16)
    expect(mix.code).toContain('mix(a, a * b, k)')
    expect(mix.code).toContain('let result = clamp(blended, vec3<f32>(0.0), vec3<f32>(1.0));')

    const ramp = generateNodeShader(
      step('color-ramp', { low: '#ff0000', high: '#00ff00', midpoint: 0.25 }, { in: 'g:out' }),
    )
    expect([...ramp.uniforms.slice(0, 7)]).toEqual([1, 0, 0, 0.25, 0, 1, 0])
    expect(ramp.code).toContain('params.p1.x')
  })

  it('passes Mix input bindings in definition order and emits Factor texture or default', () => {
    const connected = generateNodeShader(
      step('mix', { dataType: 'normal' }, { a: 'a:out', b: 'b:out', factor: 'f:out' }),
    )
    expect(connected.inputs).toEqual([
      { portId: 'a', textureKey: 'a:out' },
      { portId: 'b', textureKey: 'b:out' },
      { portId: 'factor', textureKey: 'f:out' },
    ])
    expect(connected.code).toContain('@binding(2) var tex0: texture_2d<f32>;')
    expect(connected.code).toContain('@binding(3) var tex1: texture_2d<f32>;')
    expect(connected.code).toContain('@binding(4) var tex2: texture_2d<f32>;')
    expect(connected.code).toContain('textureSampleLevel(tex2, samp, uv, 0.0).r')
    expect(connected.code).toContain('let k = clamp(factor, 0.0, 1.0);')
    expect(connected.code).not.toContain('opacity')

    const unconnected = generateNodeShader(
      step('mix', { dataType: 'color' }, { a: 'a:out', b: 'b:out', factor: null }),
    )
    expect(unconnected.inputs).toEqual([
      { portId: 'a', textureKey: 'a:out' },
      { portId: 'b', textureKey: 'b:out' },
      { portId: 'factor', textureKey: null },
    ])
    expect(unconnected.code).toContain('let factor = 0.5;')
    expect(unconnected.code).not.toContain('textureSampleLevel(tex2')
    expect(unconnected.code).toContain('let k = clamp(factor, 0.0, 1.0);')
  })

  it('passes step input bindings to shader hooks for uniform packing and shader generation', () => {
    const previous = replaceNodeRegistry(createNodeRegistry())
    try {
      const seen: Array<Record<string, string | null>> = []
      registerNode({
        definition: {
          type: 'input-probe',
          label: 'Input Probe',
          category: 'filter',
          description: 'Test shader input binding contract.',
          inputs: [{ id: 'in', label: 'Input', kind: 'gray', optional: true }],
          outputs: [{ id: 'out', label: 'Output', kind: 'gray' }],
          params: [],
        },
        shader: ({ inputs }) => {
          seen.push({ ...inputs })
          return {
            uniforms: new Float32Array(16),
            fragmentBody: '@fragment\nfn fs() -> @location(0) vec4<f32> { return vec4<f32>(1.0); }',
          }
        },
      })
      const probeStep: PreviewStep = {
        nodeId: 'probe',
        nodeType: 'input-probe',
        portId: 'out',
        inputs: { in: 'upstream:out' },
        resolution: 256,
        params: {},
      }
      packUniforms(probeStep)
      generateNodeShader(probeStep)
      expect(seen).toEqual([{ in: 'upstream:out' }, { in: 'upstream:out' }])
    } finally {
      replaceNodeRegistry(previous)
    }
  })

  it('packs math operations, channel-split components and channel-merge inputs', () => {
    expect(packUniforms(step('math', { operation: 'subtract' }))[0]).toBe(1)
    expect(packUniforms(step('math', { operation: 'max' }))[0]).toBe(4)

    const split = generateNodeShader(step('channel-split', {}, { in: 'c:out' }, 'g'))
    expect(split.code).toContain('.g;')
    expect(split.uniforms).toHaveLength(16)

    const merge = generateNodeShader(
      step(
        'channel-merge',
        {},
        { r: 'r:out', g: 'g:out', b: 'b:out', a: null },
      ),
    )
    expect(merge.inputs.map((input) => input.portId)).toEqual(['r', 'g', 'b', 'a'])
    expect(merge.code).toContain('@binding(5) var tex3: texture_2d<f32>;')
    expect(merge.code).toContain('vec4<f32>(r, g, b, a)')
  })

  it('generates workspace source copy and channel-extract shaders', () => {
    const copy = generateSourceShader()
    expect(copy).toContain('@group(0) @binding(0) var samp: sampler;')
    expect(copy).toContain('@group(0) @binding(1) var tex0: texture_2d<f32>;')
    expect(copy).toContain('return textureSampleLevel(tex0, samp, uv, 0.0);')
    expect(copy).toContain('@vertex')
    expect(copy).toContain('fn vs(')

    for (const channel of ['r', 'g', 'b', 'a'] as const) {
      const extracted = generateSourceShader(channel)
      expect(extracted).toContain(`let v = color.${channel};`)
      expect(extracted).toContain('return vec4<f32>(v, v, v, 1.0);')
    }
  })

  it('rejects unsupported node types and invalid ports', () => {
    expect(() => generateNodeShader(step('material-output', {}))).toThrow(
      /Unsupported preview node type/,
    )
    expect(() => generateNodeShader({ ...step('noise'), nodeType: 'mystery' })).toThrow(
      /Unsupported preview node type/,
    )
    expect(() => generateNodeShader(step('noise', {}, {}, 'missing'))).toThrow(
      /no output port/,
    )
  })
})
