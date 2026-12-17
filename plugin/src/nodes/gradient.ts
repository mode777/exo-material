import type { NodeRegistration } from '../framework/nodeContract'
import { numberParam } from '../framework/nodeUtils'
import { registerNode } from '../framework/nodeRegistry'

const registration: NodeRegistration = {
  definition: {
    type: 'gradient',
    label: 'Gradient',
    category: 'generator',
    description: 'Linear grayscale gradient.',
    inputs: [],
    outputs: [{ id: 'out', label: 'Output', kind: 'gray' }],
    params: [
      { key: 'angle', label: 'Angle', type: 'number', defaultValue: 0, min: 0, max: 360, step: 1 },
      { key: 'scale', label: 'Scale', type: 'number', defaultValue: 1, min: 0.01, step: 0.1 },
    ],
  },
  shader: ({ params }) => {
    const uniforms = new Float32Array(16)
    uniforms[0] = (numberParam(params, 'angle', 0) * Math.PI) / 180
    uniforms[1] = numberParam(params, 'scale', 1)
    return {
      uniforms,
      fragmentBody: `
@fragment
fn fs(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let direction = vec2<f32>(cos(params.p0.x), sin(params.p0.x));
  let v = clamp(dot(uv - vec2<f32>(0.5, 0.5), direction) * params.p0.y + 0.5, 0.0, 1.0);
  return vec4<f32>(v, v, v, 1.0);
}`,
    }
  },
}

registerNode(registration)
