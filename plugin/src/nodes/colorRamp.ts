import type { NodeRegistration } from '../framework/nodeContract'
import { numberParam, parseHexColor, stringParam } from '../framework/nodeUtils'
import { registerNode } from '../framework/nodeRegistry'

const registration: NodeRegistration = {
  definition: {
    type: 'color-ramp',
    label: 'Color Ramp',
    category: 'ramp',
    description: 'Maps a grayscale value through a color ramp.',
    inputs: [{ id: 'in', label: 'Input', kind: 'gray' }],
    outputs: [{ id: 'out', label: 'Color', kind: 'color' }],
    params: [
      { key: 'low', label: 'Low color', type: 'color', defaultValue: '#000000' },
      { key: 'high', label: 'High color', type: 'color', defaultValue: '#ffffff' },
      { key: 'midpoint', label: 'Midpoint', type: 'number', defaultValue: 0.5, min: 0, max: 1, step: 0.01 },
    ],
  },
  shader: ({ params }) => {
    const uniforms = new Float32Array(16)
    const low = parseHexColor(stringParam(params, 'low', '#000000'), [0, 0, 0])
    const high = parseHexColor(stringParam(params, 'high', '#ffffff'), [1, 1, 1])
    uniforms[0] = low[0]
    uniforms[1] = low[1]
    uniforms[2] = low[2]
    uniforms[3] = numberParam(params, 'midpoint', 0.5)
    uniforms[4] = high[0]
    uniforms[5] = high[1]
    uniforms[6] = high[2]
    return {
      uniforms,
      fragmentBody: `
@fragment
fn fs(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let input = clamp(textureSampleLevel(tex0, samp, uv, 0.0).r, 0.0, 1.0);
  let low = vec3<f32>(params.p0.x, params.p0.y, params.p0.z);
  let mid = clamp(params.p0.w, 0.001, 0.999);
  let high = vec3<f32>(params.p1.x, params.p1.y, params.p1.z);
  var t = 0.0;
  if (input <= mid) {
    t = 0.5 * input / mid;
  } else {
    t = 0.5 + 0.5 * (input - mid) / (1.0 - mid);
  }
  return vec4<f32>(mix(low, high, clamp(t, 0.0, 1.0)), 1.0);
}`,
    }
  },
}

registerNode(registration)
