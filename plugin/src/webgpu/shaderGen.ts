import type { ParamValues } from '../graph/types'
import { getNodeRegistration, listNodeRegistrations } from '../framework/nodeRegistry'
import type { PreviewStep } from './graphPlan'
import type { ImageChannel } from './workspaceSources'

export const PREVIEW_NODE_TYPES: ReadonlySet<string> = new Set(
  listNodeRegistrations()
    .filter((registration) => Boolean(registration.shader))
    .map((registration) => registration.definition.type),
)

export interface ShaderInputBinding {
  portId: string
  textureKey: string | null
}

export interface GeneratedNodeShader {
  code: string
  inputs: ShaderInputBinding[]
  uniforms: Float32Array
}

export function shaderPipelineCacheKey(
  step: PreviewStep,
  shader: GeneratedNodeShader,
): string {
  return `${step.nodeType}:${step.portId}:${shader.inputs.length}:${shader.code}`
}

export function nodeShaderBindGroupLayoutEntries(
  inputCount: number,
): GPUBindGroupLayoutEntry[] {
  const entries: GPUBindGroupLayoutEntry[] = [
    {
      binding: 0,
      visibility: GPUShaderStage.FRAGMENT,
      buffer: { type: 'uniform' },
    },
  ]
  if (inputCount <= 0) return entries
  entries.push({
    binding: 1,
    visibility: GPUShaderStage.FRAGMENT,
    sampler: { type: 'filtering' },
  })
  for (let index = 0; index < inputCount; index += 1) {
    entries.push({
      binding: index + 2,
      visibility: GPUShaderStage.FRAGMENT,
      texture: { sampleType: 'float' },
    })
  }
  return entries
}

export function createNodeShaderPipelineLayout(
  device: GPUDevice,
  inputCount: number,
): GPUPipelineLayout {
  const bindGroupLayout = device.createBindGroupLayout({
    label: 'node-shader-bind-group-layout',
    entries: nodeShaderBindGroupLayoutEntries(inputCount),
  })
  return device.createPipelineLayout({
    label: 'node-shader-pipeline-layout',
    bindGroupLayouts: [bindGroupLayout],
  })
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

function textureDeclarations(inputs: ShaderInputBinding[]): string {
  if (inputs.length === 0) return ''
  const lines = ['@group(0) @binding(1) var samp: sampler;']
  inputs.forEach((_, index) => {
    lines.push(`@group(0) @binding(${index + 2}) var tex${index}: texture_2d<f32>;`)
  })
  return `\n${lines.join('\n')}`
}

export function packUniforms(step: PreviewStep): Float32Array {
  const registration = getNodeRegistration(step.nodeType)
  if (!registration?.shader) {
    throw new Error(`Unsupported preview node type "${step.nodeType}".`)
  }
  return registration.shader({
    params: step.params,
    portId: step.portId,
    resolution: step.resolution,
    inputs: step.inputs,
  }).uniforms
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
  const registration = getNodeRegistration(step.nodeType)
  if (!registration?.shader) {
    throw new Error(`Unsupported preview node type "${step.nodeType}".`)
  }
  const definition = registration.definition
  if (!definition.outputs.some((port) => port.id === step.portId)) {
    throw new Error(`Node "${step.nodeId}" has no output port "${step.portId}".`)
  }
  const inputs: ShaderInputBinding[] = definition.inputs.map((port) => ({
    portId: port.id,
    textureKey: step.inputs[port.id] ?? null,
  }))
  const contribution = registration.shader({
    params: step.params as ParamValues,
    portId: step.portId,
    resolution: step.resolution,
    inputs: step.inputs,
  })
  const code = `struct Params {
  p0: vec4<f32>,
  p1: vec4<f32>,
  p2: vec4<f32>,
  p3: vec4<f32>,
};

@group(0) @binding(0) var<uniform> params: Params;${textureDeclarations(inputs)}

${VERTEX_SHADER}
${contribution.fragmentBody}
`
  return { code, inputs, uniforms: contribution.uniforms }
}
