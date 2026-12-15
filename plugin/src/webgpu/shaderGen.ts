import { getNodeDefinition } from '../graph/catalog'
import type { ParamValues } from '../graph/types'
import type { PreviewStep } from './graphPlan'
import type { ImageChannel } from './workspaceSources'

export const PREVIEW_NODE_TYPES = new Set([
  'noise',
  'voronoi',
  'gradient',
  'checker',
  'blur',
  'mix',
  'color-ramp',
  'math',
  'channel-split',
  'channel-merge',
])

export interface ShaderInputBinding {
  portId: string
  textureKey: string | null
}

export interface GeneratedNodeShader {
  code: string
  inputs: ShaderInputBinding[]
  uniforms: Float32Array
}

const VERTEX_SHADER = `struct VertexOutput {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vs(@builtin(vertex_index) index: u32) -> VertexOutput {
  var positions = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>(3.0, -1.0),
    vec2<f32>(-1.0, 3.0)
  );
  let p = positions[index];
  var out: VertexOutput;
  out.position = vec4<f32>(p, 0.0, 1.0);
  out.uv = vec2<f32>(p.x * 0.5 + 0.5, 1.0 - (p.y * 0.5 + 0.5));
  return out;
}`

function numberParam(params: ParamValues, key: string, fallback: number): number {
  const value = params[key]
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function stringParam(params: ParamValues, key: string, fallback: string): string {
  const value = params[key]
  return typeof value === 'string' ? value : fallback
}

function parseHexColor(value: string, fallback: [number, number, number]): [number, number, number] {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value)
  if (!match) return fallback
  return [
    parseInt(match[1], 16) / 255,
    parseInt(match[2], 16) / 255,
    parseInt(match[3], 16) / 255,
  ]
}

const MATH_OPERATIONS: Record<string, number> = {
  add: 0,
  subtract: 1,
  multiply: 2,
  min: 3,
  max: 4,
}

export function packUniforms(step: PreviewStep): Float32Array {
  const data = new Float32Array(16)
  const p = step.params
  switch (step.nodeType) {
    case 'noise':
      data[0] = numberParam(p, 'scale', 8)
      data[1] = numberParam(p, 'octaves', 4)
      data[2] = numberParam(p, 'seed', 0)
      break
    case 'voronoi':
      data[0] = numberParam(p, 'scale', 8)
      data[1] = numberParam(p, 'seed', 0)
      break
    case 'gradient':
      data[0] = (numberParam(p, 'angle', 0) * Math.PI) / 180
      data[1] = numberParam(p, 'scale', 1)
      break
    case 'checker':
      data[0] = numberParam(p, 'scale', 8)
      break
    case 'blur':
      data[0] = numberParam(p, 'radius', 4)
      data[1] = 1 / step.resolution
      data[2] = 1 / step.resolution
      break
    case 'mix':
      data[0] = numberParam(p, 'opacity', 0.5)
      break
    case 'color-ramp': {
      const low = parseHexColor(stringParam(p, 'low', '#000000'), [0, 0, 0])
      const high = parseHexColor(stringParam(p, 'high', '#ffffff'), [1, 1, 1])
      data[0] = low[0]
      data[1] = low[1]
      data[2] = low[2]
      data[3] = numberParam(p, 'midpoint', 0.5)
      data[4] = high[0]
      data[5] = high[1]
      data[6] = high[2]
      break
    }
    case 'math':
      data[0] = MATH_OPERATIONS[stringParam(p, 'operation', 'multiply')] ?? 2
      break
    default:
      break
  }
  return data
}

function textureDeclarations(inputs: ShaderInputBinding[]): string {
  if (inputs.length === 0) return ''
  const lines = ['@group(0) @binding(1) var samp: sampler;']
  inputs.forEach((_, index) => {
    lines.push(`@group(0) @binding(${index + 2}) var tex${index}: texture_2d<f32>;`)
  })
  return `\n${lines.join('\n')}`
}

function fragmentBody(step: PreviewStep): string {
  switch (step.nodeType) {
    case 'noise':
      return `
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
}`
    case 'voronoi':
      return `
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
}`
    case 'gradient':
      return `
@fragment
fn fs(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let direction = vec2<f32>(cos(params.p0.x), sin(params.p0.x));
  let v = clamp(dot(uv - vec2<f32>(0.5, 0.5), direction) * params.p0.y + 0.5, 0.0, 1.0);
  return vec4<f32>(v, v, v, 1.0);
}`
    case 'checker':
      return `
@fragment
fn fs(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let scale = max(params.p0.x, 1.0);
  let cell = i32(floor(uv.x * scale)) + i32(floor(uv.y * scale));
  let v = f32(cell % 2);
  return vec4<f32>(v, v, v, 1.0);
}`
    case 'blur':
      return `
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
}`
    case 'mix':
      return `
@fragment
fn fs(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let a = textureSampleLevel(tex0, samp, uv, 0.0);
  let b = textureSampleLevel(tex1, samp, uv, 0.0);
  let factor = textureSampleLevel(tex2, samp, uv, 0.0).r;
  let t = clamp(factor * params.p0.x, 0.0, 1.0);
  return vec4<f32>(mix(a.rgb, b.rgb, t), 1.0);
}`
    case 'color-ramp':
      return `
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
}`
    case 'math':
      return `
@fragment
fn fs(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let a = textureSampleLevel(tex0, samp, uv, 0.0).r;
  let b = textureSampleLevel(tex1, samp, uv, 0.0).r;
  let op = i32(params.p0.x);
  var v = 0.0;
  if (op == 0) {
    v = a + b;
  } else if (op == 1) {
    v = a - b;
  } else if (op == 2) {
    v = a * b;
  } else if (op == 3) {
    v = min(a, b);
  } else {
    v = max(a, b);
  }
  v = clamp(v, 0.0, 1.0);
  return vec4<f32>(v, v, v, 1.0);
}`
    case 'channel-split': {
      const component = ['r', 'g', 'b', 'a'].includes(step.portId) ? step.portId : 'r'
      return `
@fragment
fn fs(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let v = textureSampleLevel(tex0, samp, uv, 0.0).${component};
  return vec4<f32>(v, v, v, 1.0);
}`
    }
    case 'channel-merge':
      return `
@fragment
fn fs(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  let r = textureSampleLevel(tex0, samp, uv, 0.0).r;
  let g = textureSampleLevel(tex1, samp, uv, 0.0).r;
  let b = textureSampleLevel(tex2, samp, uv, 0.0).r;
  let a = textureSampleLevel(tex3, samp, uv, 0.0).r;
  return vec4<f32>(r, g, b, a);
}`
    default:
      throw new Error(`No fragment shader for preview node type "${step.nodeType}".`)
  }
}

export function generateSourceShader(channel?: ImageChannel): string {
  const fragment = channel
    ? `let color = textureSampleLevel(tex0, samp, uv, 0.0);
  let v = color.${channel};
  return vec4<f32>(v, v, v, 1.0);`
    : 'return textureSampleLevel(tex0, samp, uv, 0.0);'
  return `@group(0) @binding(0) var samp: sampler;
@group(0) @binding(1) var tex0: texture_2d<f32>;

${VERTEX_SHADER}

@fragment
fn fs(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
  ${fragment}
}
`
}

export function generateNodeShader(step: PreviewStep): GeneratedNodeShader {
  if (!PREVIEW_NODE_TYPES.has(step.nodeType)) {
    throw new Error(`Unsupported preview node type "${step.nodeType}".`)
  }
  const definition = getNodeDefinition(step.nodeType)
  if (!definition) throw new Error(`Unknown preview node type "${step.nodeType}".`)
  if (!definition.outputs.some((port) => port.id === step.portId)) {
    throw new Error(`Node "${step.nodeId}" has no output port "${step.portId}".`)
  }
  const inputs: ShaderInputBinding[] = definition.inputs.map((port) => ({
    portId: port.id,
    textureKey: step.inputs[port.id] ?? null,
  }))
  const uniforms = packUniforms(step)
  const code = `struct Params {
  p0: vec4<f32>,
  p1: vec4<f32>,
  p2: vec4<f32>,
  p3: vec4<f32>,
};

@group(0) @binding(0) var<uniform> params: Params;${textureDeclarations(inputs)}

${VERTEX_SHADER}
${fragmentBody(step)}
`
  return { code, inputs, uniforms }
}
