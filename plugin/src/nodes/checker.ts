import type { NodeRegistration } from '../framework/nodeContract'
import { numberParam } from '../framework/nodeUtils'
import { registerNode } from '../framework/nodeRegistry'

const registration: NodeRegistration = {
  definition: {
    type: 'checker',
    label: 'Checker Pattern',
    category: 'generator',
    description: 'Repeating checker pattern.',
    inputs: [],
    outputs: [{ id: 'out', label: 'Output', kind: 'gray' }],
    params: [{ key: 'scale', label: 'Scale', type: 'number', defaultValue: 8, min: 1, step: 1 }],
  },
  shader: ({ params }) => {
    const uniforms = new Float32Array(16)
    uniforms[0] = numberParam(params, 'scale', 8)
    return {
      uniforms,
      fragmentBody: `
@fragment
fn fs(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let scale = max(params.p0.x, 1.0);
  let cell = i32(floor(uv.x * scale)) + i32(floor(uv.y * scale));
  let v = f32(cell % 2);
  return vec4<f32>(v, v, v, 1.0);
}`,
    }
  },
}

registerNode(registration)
