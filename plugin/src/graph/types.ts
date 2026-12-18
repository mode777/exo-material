export const PROJECT_SCHEMA_VERSION = 1

export type PortKind = 'color' | 'gray' | 'normal' | 'material'
export const MATERIAL_PORT_KIND: PortKind = 'material'
export type PbrChannel =
  | 'baseColor'
  | 'normal'
  | 'roughness'
  | 'metalness'
  | 'ao'
  | 'height'
export type MaterialChannelBindings = Partial<Record<PbrChannel, string>>
export type RgbaColor = readonly [number, number, number, number]
export type ParamActionMetadata = {
  id: string
  label: string
}

export type PortDefinition = {
  id: string
  label: string
  kind: PortKind | 'any'
  kindFromParam?: string
  optional?: boolean
  defaultRgba?: RgbaColor
  exportSuffix?: string
  pbrChannel?: PbrChannel
  materialChannels?: MaterialChannelBindings
}

export type ParamValue = number | string
export type ParamValues = Record<string, ParamValue>

type ParamDefinitionBase = {
  key: string
  label: string
  action?: ParamActionMetadata
}

export type ParamDefinition =
  | (ParamDefinitionBase & {
      type: 'number'
      defaultValue: number
      min?: number
      max?: number
      step?: number
    })
  | (ParamDefinitionBase & { type: 'string'; defaultValue: string })
  | (ParamDefinitionBase & {
      type: 'select'
      defaultValue: string
      options: Array<{ value: string; label: string }>
    })
  | (ParamDefinitionBase & { type: 'color'; defaultValue: string })

export type NodeCategory =
  | 'generator'
  | 'input'
  | 'filter'
  | 'blend'
  | 'ramp'
  | 'math'
  | 'channel'
  | 'material'
  | 'output'

export interface OutputNodeCapability {
  singleton: true
  defaultOnBlank?: { x: number; y: number }
  missingCode: string
  duplicateCode: string
}

export interface NodeDefinition {
  type: string
  label: string
  category: NodeCategory
  description: string
  inputs: PortDefinition[]
  outputs: PortDefinition[]
  params: ParamDefinition[]
  outputNode?: OutputNodeCapability
}

export interface GraphNode {
  id: string
  type: string
  x: number
  y: number
  params: ParamValues
}

export interface ConnectionEndpoint {
  nodeId: string
  portId: string
}

export interface GraphConnection {
  id: string
  from: ConnectionEndpoint
  to: ConnectionEndpoint
}

export type ExportResolution = '1k' | '2k' | '4k'
export type ExportFormat = 'png' | 'jpg'

export interface ExportSettings {
  resolution: ExportResolution
  format: ExportFormat
  jpgQuality: number
}

export interface MaterialProject {
  schemaVersion: number
  nodes: GraphNode[]
  connections: GraphConnection[]
  exportSettings: ExportSettings
}

export interface PortRef {
  nodeId: string
  portId: string
}
