import type { NodeRegistration } from '../framework/nodeContract'
import { numberParam } from '../framework/nodeUtils'
import { registerNode } from '../framework/nodeRegistry'

const registration: NodeRegistration = {
  definition: {
    type: 'mix',
    label: 'Mix',
    category: 'blend',
    description: 'Blends two color images.',
    inputs: [
      { id: 'a', label: 'A', kind: 'color' },
      { id: 'b', label: 'B', kind: 'color' },
      { id: 'factor', label: 'Factor', kind: 'gray' },
    ],
    outputs: [{ id: 'out', label: 'Output', kind: 'color' }],
    params: [{ key: 'opacity', label: 'Opacity', type: 'number', defaultValue: 0.5, min: 0, max: 1, step: 0.05 }],
  },
  shader: ({ params }) => {
    const uniforms = new Float32Array(16)
    uniforms[0] = numberParam(params, 'opacity', 0.5)
    return {
      uniforms,
      fragmentBody: `
@fragment
fn fs(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let a = textureSampleLevel(tex0, samp, uv, 0.0);
  let b = textureSampleLevel(tex1, samp, uv, 0.0);
  let factor = textureSampleLevel(tex2, samp, uv, 0.0).r;
  let t = clamp(factor * params.p0.x, 0.0, 1.0);
  return vec4<f32>(mix(a.rgb, b.rgb, t), 1.0);
}`,
    }
  },
}

registerNode(registration)
