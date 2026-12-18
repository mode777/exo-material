import type { NodeRegistration } from '../framework/nodeContract'
import { numberParam } from '../framework/nodeUtils'
import { registerNode } from '../framework/nodeRegistry'

const registration: NodeRegistration = {
  definition: {
    type: 'blend-normal',
    label: 'Blend Normal',
    category: 'blend',
    description: 'Blends two normal maps with angle-corrected Reoriented Normal Mapping.',
    inputs: [
      { id: 'a', label: 'A', kind: 'normal' },
      { id: 'b', label: 'B', kind: 'normal' },
      { id: 'factor', label: 'Factor', kind: 'gray' },
    ],
    outputs: [{ id: 'out', label: 'Output', kind: 'normal' }],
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
  let a = normalize(textureSampleLevel(tex0, samp, uv, 0.0).rgb * 2.0 - 1.0);
  let b = normalize(textureSampleLevel(tex1, samp, uv, 0.0).rgb * 2.0 - 1.0);
  let factor = textureSampleLevel(tex2, samp, uv, 0.0).r;
  let t = vec3<f32>(a.x, a.y, a.z + 1.0);
  let u = vec3<f32>(-b.x, -b.y, b.z);
  let rnm = normalize(t * dot(t, u) - u * t.z);
  let k = clamp(factor * params.p0.x, 0.0, 1.0);
  let blended = normalize(mix(a, rnm, k));
  return vec4<f32>(blended * 0.5 + 0.5, 1.0);
}`,
    }
  },
}

registerNode(registration)
