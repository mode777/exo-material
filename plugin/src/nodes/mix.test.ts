import { describe, expect, it } from 'vitest'
import { getNodeRegistration } from '../framework/nodeRegistry'
import { resolvePortKind } from '../framework/nodeUtils'
import type { ParamValues } from '../graph/types'
import './mix'

function shader(
  params: ParamValues = {},
  inputs: Record<string, string | null> = { a: 'a:out', b: 'b:out', factor: null },
) {
  const hook = getNodeRegistration('mix')?.shader
  if (!hook) throw new Error('mix must register a shader hook')
  return hook({ params, portId: 'out', resolution: 256, inputs })
}

describe('mix node', () => {
  it('registers dynamic ports, merged selection parameters, an optional Factor, and no opacity', () => {
    const definition = getNodeRegistration('mix')?.definition
    expect(definition).toEqual({
      type: 'mix',
      label: 'Mix',
      category: 'blend',
      description: 'Blends two inputs with Blender-style mix modes, scalar mixing, or normal blending.',
      inputs: [
        { id: 'a', label: 'A', kind: 'any', kindFromParam: 'dataType' },
        { id: 'b', label: 'B', kind: 'any', kindFromParam: 'dataType' },
        { id: 'factor', label: 'Factor', kind: 'gray', optional: true },
      ],
      outputs: [{ id: 'out', label: 'Output', kind: 'any', kindFromParam: 'dataType' }],
      params: [
        {
          key: 'dataType',
          label: 'Data Type',
          type: 'select',
          defaultValue: 'color',
          options: [
            { value: 'color', label: 'Color' },
            { value: 'gray', label: 'Float' },
            { value: 'normal', label: 'Normal' },
          ],
        },
        {
          key: 'blendType',
          label: 'Blend Type',
          type: 'select',
          defaultValue: 'mix',
          options: [
            { value: 'mix', label: 'Mix' },
            { value: 'darken', label: 'Darken' },
            { value: 'multiply', label: 'Multiply' },
            { value: 'burn', label: 'Burn' },
            { value: 'lighten', label: 'Lighten' },
            { value: 'screen', label: 'Screen' },
            { value: 'overlay', label: 'Overlay' },
            { value: 'soft-light', label: 'Soft Light' },
            { value: 'hard-light', label: 'Hard Light' },
            { value: 'difference', label: 'Difference' },
            { value: 'exclusion', label: 'Exclusion' },
            { value: 'hue', label: 'Hue' },
            { value: 'saturation', label: 'Saturation' },
            { value: 'color', label: 'Color' },
            { value: 'value', label: 'Value' },
            { value: 'divide', label: 'Divide' },
            { value: 'add', label: 'Add' },
            { value: 'subtract', label: 'Subtract' },
            { value: 'linear-light', label: 'Linear Light' },
            { value: 'dodge', label: 'Dodge' },
          ],
        },
        {
          key: 'clampFactor',
          label: 'Clamp Factor',
          type: 'select',
          defaultValue: 'on',
          options: [
            { value: 'on', label: 'On' },
            { value: 'off', label: 'Off' },
          ],
        },
        {
          key: 'clampResult',
          label: 'Clamp Result',
          type: 'select',
          defaultValue: 'off',
          options: [
            { value: 'on', label: 'On' },
            { value: 'off', label: 'Off' },
          ],
        },
      ],
    })
    expect(definition?.params.some((param) => param.key === 'opacity')).toBe(false)
  })

  it('resolves input and output port kinds from the selected data type', () => {
    const definition = getNodeRegistration('mix')?.definition
    if (!definition) throw new Error('Missing mix definition')
    const ports = [...definition.inputs, ...definition.outputs]
    for (const [dataType, expected] of [
      ['color', 'color'],
      ['gray', 'gray'],
      ['normal', 'normal'],
    ] as const) {
      for (const port of ports) {
        const kind = resolvePortKind(port, { dataType }, definition)
        if (port.id === 'factor') {
          expect(kind).toBe('gray')
        } else {
          expect(kind).toBe(expected)
        }
      }
    }
  })

  it('generates default Color Mix WGSL with a 0.5 unconnected Factor and no opacity uniform', () => {
    const result = shader()
    expect(result.uniforms).toHaveLength(16)
    const wgsl = result.fragmentBody
    expect(wgsl).toContain('textureSampleLevel(tex0')
    expect(wgsl).toContain('textureSampleLevel(tex1')
    expect(wgsl).not.toContain('textureSampleLevel(tex2')
    expect(wgsl).toContain('let factor = 0.5;')
    expect(wgsl).toContain('let k = clamp(factor, 0.0, 1.0);')
    expect(wgsl).toContain('let blended = mix(a, b, k);')
    expect(wgsl).toContain('let result = blended;')
    expect(wgsl).toContain('return vec4<f32>(result, 1.0);')
    expect(wgsl).not.toContain('opacity')
    expect(wgsl).not.toContain('params.p0')
  })

  it('samples a connected Factor input directly without opacity multiplication', () => {
    const wgsl = shader({}, { a: 'a:out', b: 'b:out', factor: 'f:out' }).fragmentBody
    expect(wgsl).toContain('let factor = textureSampleLevel(tex2, samp, uv, 0.0).r;')
    expect(wgsl).not.toContain('let factor = 0.5;')
    expect(wgsl).not.toContain('opacity')
  })

  it('supports all Blender Mix color blend modes', () => {
    const cases: Array<[string, string]> = [
      ['mix', 'let blended = mix(a, b, k);'],
      ['darken', 'let blended = mix(a, min(a, b), k);'],
      ['multiply', 'let blended = mix(a, a * b, k);'],
      ['burn', 'let burned ='],
      ['lighten', 'let blended = mix(a, max(a, b), k);'],
      ['screen', 'let screened ='],
      ['overlay', 'let overlaid = select'],
      ['soft-light', 'let soft = select'],
      ['hard-light', 'let hard = select'],
      ['difference', 'let blended = mix(a, abs(a - b), k);'],
      ['exclusion', 'let excluded ='],
      ['hue', 'mix_set_saturation(b, mix_saturation(a))'],
      ['saturation', 'mix_set_saturation(a, mix_saturation(b))'],
      ['color', 'let color = mix_set_luminance(b, mix_luminance(a));'],
      ['value', 'let value = mix_value(a, b);'],
      ['divide', 'let divided ='],
      ['add', 'let blended = mix(a, a + b, k);'],
      ['subtract', 'let blended = mix(a, a - b, k);'],
      ['linear-light', 'let linear_light ='],
      ['dodge', 'let dodged = min'],
    ]
    for (const [blendType, expected] of cases) {
      expect(shader({ dataType: 'color', blendType }).fragmentBody).toContain(expected)
    }
  })

  it('uses the Blender/W3C soft-light branch for low backdrop values', () => {
    const wgsl = shader({ dataType: 'color', blendType: 'soft-light' }).fragmentBody
    expect(wgsl).toContain(
      'let d = select(sqrt(a), ((16.0 * a - 12.0) * a + 4.0) * a, a <= vec3<f32>(0.25));',
    )
    expect(wgsl).toContain(
      'let soft = select(a + (2.0 * b - 1.0) * (d - a), a - (1.0 - 2.0 * b) * a * (1.0 - a), b <= vec3<f32>(0.5));',
    )
  })

  it('applies clampFactor and clampResult independently', () => {
    const factorOff = shader({ clampFactor: 'off' }).fragmentBody
    expect(factorOff).toContain('let k = factor;')
    expect(factorOff).not.toContain('clamp(factor, 0.0, 1.0)')
    expect(factorOff).toContain('let result = blended;')

    const resultOn = shader({ clampResult: 'on' }).fragmentBody
    expect(resultOn).toContain('let k = clamp(factor, 0.0, 1.0);')
    expect(resultOn).toContain(
      'let result = clamp(blended, vec3<f32>(0.0), vec3<f32>(1.0));',
    )

    const bothOff = shader({ clampFactor: 'off', clampResult: 'off' }).fragmentBody
    expect(bothOff).toContain('let k = factor;')
    expect(bothOff).toContain('let result = blended;')
  })

  it('generates Float/Gray mode scalar mixing with gray-compatible RGB output', () => {
    const wgsl = shader({ dataType: 'gray', clampFactor: 'on', clampResult: 'on' }).fragmentBody
    expect(wgsl).toContain('let a = textureSampleLevel(tex0, samp, uv, 0.0).r;')
    expect(wgsl).toContain('let b = textureSampleLevel(tex1, samp, uv, 0.0).r;')
    expect(wgsl).toContain('let k = clamp(factor, 0.0, 1.0);')
    expect(wgsl).toContain('let blended = mix(a, b, k);')
    expect(wgsl).toContain('let result = clamp(blended, 0.0, 1.0);')
    expect(wgsl).toContain('return vec4<f32>(result, result, result, 1.0);')
  })

  it('generates Normal mode angle-corrected RNM blending with direct Factor and clamps', () => {
    const wgsl = shader({ dataType: 'normal', clampFactor: 'on', clampResult: 'on' }).fragmentBody
    expect(wgsl).toContain('textureSampleLevel(tex0')
    expect(wgsl).toContain('textureSampleLevel(tex1')
    expect(wgsl).not.toContain('textureSampleLevel(tex2')
    expect(wgsl).toContain('* 2.0 - 1.0')
    expect(wgsl).toContain('a.z + 1.0')
    expect(wgsl).toContain('-b.x')
    expect(wgsl).toContain('-b.y')
    expect(wgsl).toContain('dot(t, u)')
    expect(wgsl).toContain('normalize(t * dot(t, u) - u * t.z)')
    expect(wgsl).toContain('let k = clamp(factor, 0.0, 1.0);')
    expect(wgsl).toContain('normalize(mix(a, rnm, k))')
    expect(wgsl).toContain('let encoded = blended * 0.5 + 0.5;')
    expect(wgsl).toContain(
      'let result = clamp(encoded, vec3<f32>(0.0), vec3<f32>(1.0));',
    )
    expect(wgsl).toContain('return vec4<f32>(result, 1.0);')
    expect(wgsl).not.toContain('opacity')

    const connected = shader(
      { dataType: 'normal', clampResult: 'off' },
      { a: 'a:out', b: 'b:out', factor: 'f:out' },
    ).fragmentBody
    expect(connected).toContain('let factor = textureSampleLevel(tex2, samp, uv, 0.0).r;')
    expect(connected).toContain('let result = encoded;')
  })
})
