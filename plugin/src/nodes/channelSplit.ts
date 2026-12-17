import type { NodeRegistration } from '../framework/nodeContract'
import { registerNode } from '../framework/nodeRegistry'

const registration: NodeRegistration = {
  definition: {
    type: 'channel-split',
    label: 'Channel Split',
    category: 'channel',
    description: 'Splits a color image into RGBA grayscale maps.',
    inputs: [{ id: 'in', label: 'Color', kind: 'color' }],
    outputs: [
      { id: 'r', label: 'R', kind: 'gray' },
      { id: 'g', label: 'G', kind: 'gray' },
      { id: 'b', label: 'B', kind: 'gray' },
      { id: 'a', label: 'A', kind: 'gray' },
    ],
    params: [],
  },
  shader: ({ portId }) => {
    const component = ['r', 'g', 'b', 'a'].includes(portId) ? portId : 'r'
    return {
      uniforms: new Float32Array(16),
      fragmentBody: `
@fragment
fn fs(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let v = textureSampleLevel(tex0, samp, uv, 0.0).${component};
  return vec4<f32>(v, v, v, 1.0);
}`,
    }
  },
}

registerNode(registration)
