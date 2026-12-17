import type { NodeRegistration } from '../framework/nodeContract'
import { registerNode } from '../framework/nodeRegistry'

const registration: NodeRegistration = {
  definition: {
    type: 'channel-merge',
    label: 'Channel Merge',
    category: 'channel',
    description: 'Merges RGB(A) grayscale maps into a color image.',
    inputs: [
      { id: 'r', label: 'R', kind: 'gray' },
      { id: 'g', label: 'G', kind: 'gray' },
      { id: 'b', label: 'B', kind: 'gray' },
      { id: 'a', label: 'A', kind: 'gray', optional: true },
    ],
    outputs: [{ id: 'out', label: 'Color', kind: 'color' }],
    params: [],
  },
  shader: () => ({
    uniforms: new Float32Array(16),
    fragmentBody: `
@fragment
fn fs(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let r = textureSampleLevel(tex0, samp, uv, 0.0).r;
  let g = textureSampleLevel(tex1, samp, uv, 0.0).r;
  let b = textureSampleLevel(tex2, samp, uv, 0.0).r;
  let a = textureSampleLevel(tex3, samp, uv, 0.0).r;
  return vec4<f32>(r, g, b, a);
}`,
  }),
}

registerNode(registration)
