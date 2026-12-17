import type { NodeRegistration } from '../framework/nodeContract'
import { numberParam } from '../framework/nodeUtils'
import { registerNode } from '../framework/nodeRegistry'

const registration: NodeRegistration = {
  definition: {
    type: 'blur',
    label: 'Blur',
    category: 'filter',
    description: 'Blurs a color image.',
    inputs: [{ id: 'in', label: 'Input', kind: 'color' }],
    outputs: [{ id: 'out', label: 'Output', kind: 'color' }],
    params: [{ key: 'radius', label: 'Radius', type: 'number', defaultValue: 4, min: 0, step: 1 }],
  },
  shader: ({ params, resolution }) => {
    const uniforms = new Float32Array(16)
    uniforms[0] = numberParam(params, 'radius', 4)
    uniforms[1] = 1 / resolution
    uniforms[2] = 1 / resolution
    return {
      uniforms,
      fragmentBody: `
@fragment
fn fs(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let texel = vec2<f32>(params.p0.y, params.p0.z) * params.p0.x;
  var sum = vec3<f32>(0.0);
  for (var y: i32 = -1; y <= 1; y = y + 1) {
    for (var x: i32 = -1; x <= 1; x = x + 1) {
      let offset = vec2<f32>(f32(x), f32(y)) * texel;
      let p = clamp(uv + offset, vec2<f32>(0.0, 0.0), vec2<f32>(1.0, 1.0));
      sum += textureSampleLevel(tex0, samp, p, 0.0).rgb;
    }
  }
  let color = sum / 9.0;
  return vec4<f32>(color, 1.0);
}`,
    }
  },
}

registerNode(registration)
