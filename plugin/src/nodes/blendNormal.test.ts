import { describe, expect, it } from 'vitest'
import { getNodeRegistration } from '../framework/nodeRegistry'
import type { ParamValues } from '../graph/types'
import './blendNormal'

function shader(params: ParamValues) {
  const hook = getNodeRegistration('blend-normal')?.shader
  if (!hook) throw new Error('blend-normal must register a shader hook')
  return hook({ params, portId: 'out', resolution: 256 })
}

describe('blend-normal node', () => {
  it('registers normal ports, a gray factor, a normal output, and the opacity parameter', () => {
    const definition = getNodeRegistration('blend-normal')?.definition
    expect(definition).toMatchObject({
      type: 'blend-normal',
      label: 'Blend Normal',
      category: 'blend',
      inputs: [
        { id: 'a', label: 'A', kind: 'normal' },
        { id: 'b', label: 'B', kind: 'normal' },
        { id: 'factor', label: 'Factor', kind: 'gray' },
      ],
      outputs: [{ id: 'out', label: 'Output', kind: 'normal' }],
      params: [
        {
          key: 'opacity',
          label: 'Opacity',
          type: 'number',
          defaultValue: 0.5,
          min: 0,
          max: 1,
          step: 0.05,
        },
      ],
    })
  })

  it('packs opacity into uniforms[0] with a 0.5 fallback', () => {
    expect(shader({ opacity: 0.75 }).uniforms[0]).toBe(0.75)
    expect(shader({}).uniforms[0]).toBe(0.5)
    expect(shader({ opacity: 'invalid' }).uniforms[0]).toBe(0.5)
    expect(shader({ opacity: Number.NaN }).uniforms[0]).toBe(0.5)
  })

  it('generates decoded RNM blending with a clamped factor and encoded output', () => {
    const wgsl = shader({ opacity: 0.5 }).fragmentBody
    expect(wgsl).toContain('textureSampleLevel(tex0')
    expect(wgsl).toContain('textureSampleLevel(tex1')
    expect(wgsl).toContain('textureSampleLevel(tex2')
    expect(wgsl).toContain('* 2.0 - 1.0')
    expect(wgsl).toContain('a.z + 1.0')
    expect(wgsl).toContain('-b.x')
    expect(wgsl).toContain('-b.y')
    expect(wgsl).toContain('dot(t, u)')
    expect(wgsl).toContain('normalize(t * dot(t, u) - u * t.z)')
    expect(wgsl).toContain('clamp(factor * params.p0.x, 0.0, 1.0)')
    expect(wgsl).toContain('normalize(mix(a, rnm, k))')
    expect(wgsl).toContain('vec4<f32>(blended * 0.5 + 0.5, 1.0)')
  })
})
