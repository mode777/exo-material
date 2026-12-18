import { vi } from 'vitest'

export interface FakeBindGroupLayoutEntry {
  binding: number
  visibility?: number
  buffer?: { type?: string }
  sampler?: { type?: string }
  texture?: { sampleType?: string; viewDimension?: string }
}

export interface FakeBindGroupLayout {
  readonly __kind: 'bindGroupLayout'
  readonly label?: string
  readonly entries: FakeBindGroupLayoutEntry[]
}

export interface FakePipelineLayout {
  readonly __kind: 'pipelineLayout'
  readonly label?: string
  readonly bindGroupLayouts: FakeBindGroupLayout[]
}

export interface FakeShaderModule {
  readonly __kind: 'shaderModule'
  readonly code: string
}

export interface FakeRenderPipelineDescriptor {
  layout?: unknown
  vertex?: { module?: FakeShaderModule }
  fragment?: { module?: FakeShaderModule }
}

export interface FakePipeline {
  readonly descriptor: FakeRenderPipelineDescriptor
  readonly layoutKind: 'auto' | 'explicit'
  readonly bindGroupLayout: FakeBindGroupLayout
  readonly getBindGroupLayout: ReturnType<typeof vi.fn>
}

function fragmentVisibility(): number {
  return (
    (globalThis as unknown as { GPUShaderStage?: { FRAGMENT?: number } }).GPUShaderStage
      ?.FRAGMENT ?? 2
  )
}

export function createFakeShaderModule(code: string): FakeShaderModule {
  return { __kind: 'shaderModule', code }
}

export function createFakeBindGroupLayout(descriptor: {
  label?: string
  entries: FakeBindGroupLayoutEntry[]
}): FakeBindGroupLayout {
  return {
    __kind: 'bindGroupLayout',
    label: descriptor.label,
    entries: descriptor.entries.map((entry) => ({ ...entry })),
  }
}

export function createFakePipelineLayout(descriptor: {
  label?: string
  bindGroupLayouts: FakeBindGroupLayout[]
}): FakePipelineLayout {
  return {
    __kind: 'pipelineLayout',
    label: descriptor.label,
    bindGroupLayouts: descriptor.bindGroupLayouts,
  }
}

function isFakePipelineLayout(value: unknown): value is FakePipelineLayout {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { __kind?: unknown }).__kind === 'pipelineLayout'
  )
}

function isFakeBindGroupLayout(value: unknown): value is FakeBindGroupLayout {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { __kind?: unknown }).__kind === 'bindGroupLayout'
  )
}

// Models WebGPU's `layout: 'auto'` behavior: bindings not statically referenced
// by the shader entry points are omitted from the inferred bind group layout.
function inferAutoLayout(code: string): FakeBindGroupLayout {
  const declarationPattern =
    /@group\((\d+)\)\s*@binding\((\d+)\)\s*var(?:<([^>]+)>)?\s+([A-Za-z_]\w*)\s*:\s*([^;]+);/g
  let remaining = code
  const declarations: Array<{
    group: number
    binding: number
    addressSpace: string | undefined
    name: string
    type: string
    text: string
  }> = []
  for (const match of code.matchAll(declarationPattern)) {
    const declaration = {
      group: Number(match[1]),
      binding: Number(match[2]),
      addressSpace: match[3],
      name: match[4],
      type: match[5].trim(),
      text: match[0],
    }
    declarations.push(declaration)
    remaining = remaining.split(declaration.text).join('')
  }

  const entries: FakeBindGroupLayoutEntry[] = []
  for (const declaration of declarations) {
    if (declaration.group !== 0) continue
    const reference = new RegExp(`\\b${declaration.name}\\b`)
    if (!reference.test(remaining)) continue
    const visibility = fragmentVisibility()
    if (declaration.addressSpace === 'uniform' || declaration.type === 'Params') {
      entries.push({
        binding: declaration.binding,
        visibility,
        buffer: { type: 'uniform' },
      })
    } else if (declaration.type === 'sampler') {
      entries.push({
        binding: declaration.binding,
        visibility,
        sampler: { type: 'filtering' },
      })
    } else if (declaration.type.startsWith('texture_2d')) {
      entries.push({
        binding: declaration.binding,
        visibility,
        texture: { sampleType: 'float' },
      })
    }
  }
  entries.sort((left, right) => left.binding - right.binding)
  return {
    __kind: 'bindGroupLayout',
    label: 'auto-layout',
    entries,
  }
}

export function createFakePipeline(descriptor: FakeRenderPipelineDescriptor): FakePipeline {
  const code = descriptor.fragment?.module?.code ?? descriptor.vertex?.module?.code ?? ''
  let layoutKind: 'auto' | 'explicit'
  let bindGroupLayout: FakeBindGroupLayout
  if (descriptor.layout === 'auto' || descriptor.layout == null) {
    layoutKind = 'auto'
    bindGroupLayout = inferAutoLayout(code)
  } else if (isFakePipelineLayout(descriptor.layout)) {
    layoutKind = 'explicit'
    bindGroupLayout = descriptor.layout.bindGroupLayouts[0] ?? {
      __kind: 'bindGroupLayout',
      entries: [],
    }
  } else {
    throw new Error('Fake GPU received an unsupported pipeline layout.')
  }
  return {
    descriptor,
    layoutKind,
    bindGroupLayout,
    getBindGroupLayout: vi.fn((index: number) =>
      index === 0 ? bindGroupLayout : { __kind: 'bindGroupLayout', entries: [] },
    ),
  }
}

export function validateFakeBindGroup(descriptor: {
  layout?: unknown
  entries?: Array<{ binding: number }>
}): void {
  if (!isFakeBindGroupLayout(descriptor.layout)) {
    throw new Error('Bind group layout is missing or invalid.')
  }
  if (!Array.isArray(descriptor.entries)) {
    throw new Error('Bind group entries are missing.')
  }
  const layoutBindings = new Set(descriptor.layout.entries.map((entry) => entry.binding))
  const entryBindings = new Set(descriptor.entries.map((entry) => entry.binding))
  const missing = [...layoutBindings]
    .filter((binding) => !entryBindings.has(binding))
    .sort((left, right) => left - right)
  const extra = [...entryBindings]
    .filter((binding) => !layoutBindings.has(binding))
    .sort((left, right) => left - right)
  if (missing.length > 0 || extra.length > 0) {
    throw new Error(
      `Bind group entries do not match pipeline layout: missing [${missing.join(', ')}], extra [${extra.join(', ')}].`,
    )
  }
}

export function createFakeBindGroup(descriptor: {
  layout?: unknown
  entries?: Array<{ binding: number }>
}): unknown {
  validateFakeBindGroup(descriptor)
  return descriptor
}
