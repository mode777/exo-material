import type { NodeRegistration } from '../framework/nodeContract'
import { numberParam } from '../framework/nodeUtils'
import { registerNode } from '../framework/nodeRegistry'

const registration: NodeRegistration = {
  definition: {
    type: 'noise',
    label: 'Noise',
    category: 'generator',
    description: 'Procedural noise pattern.',
    inputs: [],
    outputs: [{ id: 'out', label: 'Output', kind: 'gray' }],
    params: [
      { key: 'scale', label: 'Scale', type: 'number', defaultValue: 8, min: 1, step: 1 },
      { key: 'octaves', label: 'Octaves', type: 'number', defaultValue: 4, min: 1, max: 8, step: 1 },
      { key: 'seed', label: 'Seed', type: 'number', defaultValue: 0, min: 0, step: 1 },
    ],
  },
  shader: ({ params }) => {
    const uniforms = new Float32Array(16)
    uniforms[0] = numberParam(params, 'scale', 8)
    uniforms[1] = numberParam(params, 'octaves', 4)
    uniforms[2] = numberParam(params, 'seed', 0)
    return {
      uniforms,
      fragmentBody: `
fn hash21(p: vec2<f32>) -> f32 {
  var q = fract(p * vec2<f32>(123.34, 456.21));
  let d = dot(q, q + vec2<f32>(45.32, 45.32));
  q = q + vec2<f32>(d, d);
  return fract(q.x * q.y);
}

fn value_noise(p: vec2<f32>, seed: f32) -> f32 {
  let q = p + vec2<f32>(seed * 17.0, seed * 31.0);
  let i = floor(q);
  let f = fract(q);
  let u = f * f * (3.0 - 2.0 * f);
  let a = hash21(i);
  let b = hash21(i + vec2<f32>(1.0, 0.0));
  let c = hash21(i + vec2<f32>(0.0, 1.0));
  let d = hash21(i + vec2<f32>(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

fn fbm(p: vec2<f32>, octaves: f32, seed: f32) -> f32 {
  var total = 0.0;
  var amplitude = 0.5;
  var frequency = 1.0;
  var norm = 0.0;
  for (var i: i32 = 0; i < 8; i = i + 1) {
    if (f32(i) >= octaves) { break; }
    total += value_noise(p * frequency, seed + f32(i) * 3.7) * amplitude;
    norm += amplitude;
    amplitude *= 0.5;
    frequency *= 2.0;
  }
  return select(0.0, total / norm, norm > 0.0);
}

@fragment
fn fs(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let v = clamp(fbm(uv * params.p0.x, params.p0.y, params.p0.z), 0.0, 1.0);
  return vec4<f32>(v, v, v, 1.0);
}`,
    }
  },
}

registerNode(registration)
