import type { NodeRegistration, ParamValues } from '../framework/nodeContract'
import { stringParam } from '../framework/nodeUtils'
import { registerNode } from '../framework/nodeRegistry'

type DataType = 'color' | 'gray' | 'normal'

const DATA_TYPE_OPTIONS = [
  { value: 'color', label: 'Color' },
  { value: 'gray', label: 'Float' },
  { value: 'normal', label: 'Normal' },
]

const BLEND_TYPE_OPTIONS = [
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
]

const BLEND_TYPES = new Set(BLEND_TYPE_OPTIONS.map((option) => option.value))

const TOGGLE_OPTIONS = [
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' },
]

const DEFAULT_FACTOR = 0.5

const COLOR_HELPERS = `fn mix_luminance(c: vec3<f32>) -> f32 {
  return dot(c, vec3<f32>(0.3, 0.59, 0.11));
}

fn mix_saturation(c: vec3<f32>) -> f32 {
  return max(max(c.x, c.y), c.z) - min(min(c.x, c.y), c.z);
}

fn mix_set_saturation(c: vec3<f32>, s: f32) -> vec3<f32> {
  let mn = min(min(c.x, c.y), c.z);
  let mx = max(max(c.x, c.y), c.z);
  if (mx > mn) {
    return (c - vec3<f32>(mn)) * s / (mx - mn);
  }
  return vec3<f32>(0.0);
}

fn mix_set_luminance(c: vec3<f32>, l: f32) -> vec3<f32> {
  let d = l - mix_luminance(c);
  let shifted = c + vec3<f32>(d, d, d);
  let n = min(min(shifted.x, shifted.y), shifted.z);
  let x = max(max(shifted.x, shifted.y), shifted.z);
  if (n < 0.0) {
    return vec3<f32>(l) + (shifted - vec3<f32>(l)) * l / max(l - n, 0.00001);
  }
  if (x > 1.0) {
    return vec3<f32>(l) + (shifted - vec3<f32>(l)) * (1.0 - l) / max(x - l, 0.00001);
  }
  return shifted;
}

fn mix_value(a: vec3<f32>, b: vec3<f32>) -> vec3<f32> {
  let va = max(max(a.x, a.y), a.z);
  let vb = max(max(b.x, b.y), b.z);
  if (va > 0.0) {
    return a * (vb / va);
  }
  return vec3<f32>(vb);
}`

function dataTypeOf(params: ParamValues): DataType {
  const value = stringParam(params, 'dataType', 'color')
  return value === 'gray' || value === 'normal' ? value : 'color'
}

function blendTypeOf(params: ParamValues): string {
  const value = stringParam(params, 'blendType', 'mix')
  return BLEND_TYPES.has(value) ? value : 'mix'
}

function factorLines(inputs: Record<string, string | null>, clampFactor: boolean): string[] {
  const factor = inputs.factor
    ? 'let factor = textureSampleLevel(tex2, samp, uv, 0.0).r;'
    : `let factor = ${DEFAULT_FACTOR};`
  return [factor, clampFactor ? 'let k = clamp(factor, 0.0, 1.0);' : 'let k = factor;']
}

function blendLines(blendType: string): { helpers: string; lines: string[] } {
  switch (blendType) {
    case 'darken':
      return { helpers: '', lines: ['let blended = mix(a, min(a, b), k);'] }
    case 'multiply':
      return { helpers: '', lines: ['let blended = mix(a, a * b, k);'] }
    case 'burn':
      return {
        helpers: '',
        lines: [
          'let burned = vec3<f32>(1.0) - min(vec3<f32>(1.0), (vec3<f32>(1.0) - a) / max(b, vec3<f32>(0.00001)));',
          'let blended = mix(a, burned, k);',
        ],
      }
    case 'lighten':
      return { helpers: '', lines: ['let blended = mix(a, max(a, b), k);'] }
    case 'screen':
      return {
        helpers: '',
        lines: [
          'let screened = vec3<f32>(1.0) - (vec3<f32>(1.0) - a) * (vec3<f32>(1.0) - b);',
          'let blended = mix(a, screened, k);',
        ],
      }
    case 'overlay':
      return {
        helpers: '',
        lines: [
          'let overlaid = select(vec3<f32>(1.0) - 2.0 * (vec3<f32>(1.0) - a) * (vec3<f32>(1.0) - b), 2.0 * a * b, a < vec3<f32>(0.5));',
          'let blended = mix(a, overlaid, k);',
        ],
      }
    case 'soft-light':
      return {
        helpers: '',
        lines: [
          'let d = select(sqrt(a), ((16.0 * a - 12.0) * a + 4.0) * a, a <= vec3<f32>(0.25));',
          'let soft = select(a + (2.0 * b - 1.0) * (d - a), a - (1.0 - 2.0 * b) * a * (1.0 - a), b <= vec3<f32>(0.5));',
          'let blended = mix(a, soft, k);',
        ],
      }
    case 'hard-light':
      return {
        helpers: '',
        lines: [
          'let hard = select(vec3<f32>(1.0) - 2.0 * (vec3<f32>(1.0) - a) * (vec3<f32>(1.0) - b), 2.0 * a * b, b < vec3<f32>(0.5));',
          'let blended = mix(a, hard, k);',
        ],
      }
    case 'difference':
      return { helpers: '', lines: ['let blended = mix(a, abs(a - b), k);'] }
    case 'exclusion':
      return {
        helpers: '',
        lines: [
          'let excluded = a + b - 2.0 * a * b;',
          'let blended = mix(a, excluded, k);',
        ],
      }
    case 'hue':
      return {
        helpers: COLOR_HELPERS,
        lines: [
          'let hue = mix_set_luminance(mix_set_saturation(b, mix_saturation(a)), mix_luminance(a));',
          'let blended = mix(a, hue, k);',
        ],
      }
    case 'saturation':
      return {
        helpers: COLOR_HELPERS,
        lines: [
          'let sat = mix_set_luminance(mix_set_saturation(a, mix_saturation(b)), mix_luminance(a));',
          'let blended = mix(a, sat, k);',
        ],
      }
    case 'color':
      return {
        helpers: COLOR_HELPERS,
        lines: [
          'let color = mix_set_luminance(b, mix_luminance(a));',
          'let blended = mix(a, color, k);',
        ],
      }
    case 'value':
      return {
        helpers: COLOR_HELPERS,
        lines: ['let value = mix_value(a, b);', 'let blended = mix(a, value, k);'],
      }
    case 'divide':
      return {
        helpers: '',
        lines: [
          'let divided = a / max(b, vec3<f32>(0.00001));',
          'let blended = mix(a, divided, k);',
        ],
      }
    case 'add':
      return { helpers: '', lines: ['let blended = mix(a, a + b, k);'] }
    case 'subtract':
      return { helpers: '', lines: ['let blended = mix(a, a - b, k);'] }
    case 'linear-light':
      return {
        helpers: '',
        lines: [
          'let linear_light = a + 2.0 * b - vec3<f32>(1.0);',
          'let blended = mix(a, linear_light, k);',
        ],
      }
    case 'dodge':
      return {
        helpers: '',
        lines: [
          'let dodged = min(vec3<f32>(1.0), a / max(vec3<f32>(1.0) - b, vec3<f32>(0.00001)));',
          'let blended = mix(a, dodged, k);',
        ],
      }
    default:
      return { helpers: '', lines: ['let blended = mix(a, b, k);'] }
  }
}

function fragmentBody(helpers: string, lines: string[]): string {
  const body = lines.map((line) => `  ${line}`).join('\n')
  const prefix = helpers ? `${helpers}\n\n` : ''
  return `${prefix}@fragment
fn fs(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
${body}
}`
}

const registration: NodeRegistration = {
  definition: {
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
        options: DATA_TYPE_OPTIONS,
      },
      {
        key: 'blendType',
        label: 'Blend Type',
        type: 'select',
        defaultValue: 'mix',
        options: BLEND_TYPE_OPTIONS,
      },
      {
        key: 'clampFactor',
        label: 'Clamp Factor',
        type: 'select',
        defaultValue: 'on',
        options: TOGGLE_OPTIONS,
      },
      {
        key: 'clampResult',
        label: 'Clamp Result',
        type: 'select',
        defaultValue: 'off',
        options: TOGGLE_OPTIONS,
      },
    ],
  },
  shader: ({ params, inputs }) => {
    const dataType = dataTypeOf(params)
    const clampFactor = stringParam(params, 'clampFactor', 'on') !== 'off'
    const clampResult = stringParam(params, 'clampResult', 'off') === 'on'
    const factor = factorLines(inputs, clampFactor)

    if (dataType === 'gray') {
      const result = clampResult
        ? 'let result = clamp(blended, 0.0, 1.0);'
        : 'let result = blended;'
      return {
        uniforms: new Float32Array(16),
        fragmentBody: fragmentBody('', [
          'let a = textureSampleLevel(tex0, samp, uv, 0.0).r;',
          'let b = textureSampleLevel(tex1, samp, uv, 0.0).r;',
          ...factor,
          'let blended = mix(a, b, k);',
          result,
          'return vec4<f32>(result, result, result, 1.0);',
        ]),
      }
    }

    if (dataType === 'normal') {
      const result = clampResult
        ? 'let result = clamp(encoded, vec3<f32>(0.0), vec3<f32>(1.0));'
        : 'let result = encoded;'
      return {
        uniforms: new Float32Array(16),
        fragmentBody: fragmentBody('', [
          'let a = normalize(textureSampleLevel(tex0, samp, uv, 0.0).rgb * 2.0 - 1.0);',
          'let b = normalize(textureSampleLevel(tex1, samp, uv, 0.0).rgb * 2.0 - 1.0);',
          ...factor,
          'let t = vec3<f32>(a.x, a.y, a.z + 1.0);',
          'let u = vec3<f32>(-b.x, -b.y, b.z);',
          'let rnm = normalize(t * dot(t, u) - u * t.z);',
          'let blended = normalize(mix(a, rnm, k));',
          'let encoded = blended * 0.5 + 0.5;',
          result,
          'return vec4<f32>(result, 1.0);',
        ]),
      }
    }

    const blend = blendLines(blendTypeOf(params))
    const result = clampResult
      ? 'let result = clamp(blended, vec3<f32>(0.0), vec3<f32>(1.0));'
      : 'let result = blended;'
    return {
      uniforms: new Float32Array(16),
      fragmentBody: fragmentBody(blend.helpers, [
        'let a = textureSampleLevel(tex0, samp, uv, 0.0).rgb;',
        'let b = textureSampleLevel(tex1, samp, uv, 0.0).rgb;',
        ...factor,
        ...blend.lines,
        result,
        'return vec4<f32>(result, 1.0);',
      ]),
    }
  },
}

registerNode(registration)
