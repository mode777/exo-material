import type {
  GraphNode,
  NodeDefinition,
  ParamDefinition,
  ParamValue,
  ParamValues,
  PortDefinition,
  PortKind,
  RgbaColor,
  PbrChannel,
  OutputNodeCapability,
  ParamActionMetadata,
  MaterialChannelBindings,
} from '../graph/types'

export type {
  GraphNode,
  NodeDefinition,
  ParamDefinition,
  ParamValue,
  ParamValues,
  PortDefinition,
  PortKind,
  RgbaColor,
  PbrChannel,
  OutputNodeCapability,
  ParamActionMetadata,
  MaterialChannelBindings,
}

export type ImageChannel = 'r' | 'g' | 'b' | 'a'

export interface ResolvedImageSource {
  path: string
  channel?: ImageChannel
}

export type MaterialSourceMap = Partial<Record<PbrChannel, ResolvedImageSource>>

export interface WorkspaceTextReader {
  readText(path: string): Promise<{ path: string; version: string; text: string }>
}

export interface ShaderEvaluationContext {
  params: ParamValues
  portId: string
  resolution: number
  inputs: Record<string, string | null>
}

export interface NodeShaderContribution {
  fragmentBody: string
  uniforms: Float32Array
}

export type NodeShaderHook = (context: ShaderEvaluationContext) => NodeShaderContribution

export interface NodeSourceContext {
  nodeId: string
  portId: string
  params: ParamValues
  workspace: WorkspaceTextReader | null
}

export type NodeSourceHook = (
  context: NodeSourceContext,
) => Promise<ResolvedImageSource> | ResolvedImageSource

export interface NodeMaterialSourceContext {
  nodeId: string
  portId: string
  params: ParamValues
  workspace: WorkspaceTextReader | null
}

export type NodeMaterialSourceHook = (
  context: NodeMaterialSourceContext,
) => Promise<MaterialSourceMap> | MaterialSourceMap

export type WorkspaceFilePickerOptions = {
  multiple?: boolean
}

export type WorkspaceFilePicker = (
  options?: WorkspaceFilePickerOptions,
) => Promise<string[]>

export interface ParamActionServices {
  readonly requestFiles?: WorkspaceFilePicker
  readText(path: string): Promise<{ path: string; version: string; text: string }>
}

export interface ParamActionContext {
  node: GraphNode
  param: ParamDefinition
  services: ParamActionServices
}

export type ParamActionOutcome =
  | { status: 'selected'; patch: Record<string, ParamValue> }
  | { status: 'cancelled' }
  | { status: 'error'; error: string }

export type ParamActionHandler = (context: ParamActionContext) => Promise<ParamActionOutcome>

export interface NodeRegistration {
  definition: NodeDefinition
  shader?: NodeShaderHook
  source?: NodeSourceHook
  materialSource?: NodeMaterialSourceHook
  paramActions?: Record<string, ParamActionHandler>
}
