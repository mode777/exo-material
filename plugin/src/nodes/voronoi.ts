import type { NodeRegistration } from '../framework/nodeContract'
import { numberParam } from '../framework/nodeUtils'
import { registerNode } from '../framework/nodeRegistry'

const registration: NodeRegistration = {
  definition: {
    type: 'voronoi',
    label: 'Voronoi',
    category: 'generator',
    description: 'Procedural Voronoi cell pattern.',
    inputs: [],
    outputs: [{ id: 'out', label: 'Output', kind: 'gray' }],
    params: [
      { key: 'scale', label: 'Scale', type: 'number', defaultValue: 8, min: 1, step: 1 },
      { key: 'seed', label: 'Seed', type: 'number', defaultValue: 0, min: 0, step: 1 },
    ],
  },
  shader: ({ params }) => {
    const uniforms = new Float32Array(16)
    uniforms[0] = numberParam(params, 'scale', 8)
    uniforms[1] = numberParam(params, 'seed', 0)
    return {
      uniforms,
      fragmentBody: `
fn hash22(p: vec2<f32>) -> vec2<f32> {
  let q = vec2<f32>(dot(p, vec2<f32>(127.1, 311.7)), dot(p, vec2<f32>(269.5, 183.3)));
  return fract(sin(q) * vec2<f32>(43758.5453, 43758.5453));
}

fn voronoi(p: vec2<f32>, seed: f32) -> f32 {
  let base = p + vec2<f32>(seed * 13.0, seed * 7.0);
  let cell = floor(base);
  let f = fract(base);
  var min_dist = 8.0;
  for (var y: i32 = -1; y <= 1; y = y + 1) {
    for (var x: i32 = -1; x <= 1; x = x + 1) {
      let neighbor = vec2<f32>(f32(x), f32(y));
      let point = neighbor + hash22(cell + neighbor) - f;
      min_dist = min(min_dist, length(point));
    }
  }
  return clamp(min_dist, 0.0, 1.0);
}

@fragment
fn fs(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let v = voronoi(uv * params.p0.x, params.p0.y);
  return vec4<f32>(v, v, v, 1.0);
}`,
    }
  },
}

registerNode(registration)
