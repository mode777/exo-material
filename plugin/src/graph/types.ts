export const PROJECT_SCHEMA_VERSION = 1

export type PortKind = 'color' | 'gray' | 'normal'
export type PortDefinition = {
  id: string
  label: string
  kind: PortKind | 'any'
  optional?: boolean
}

export type ParamValue = number | string
export type ParamValues = Record<string, ParamValue>

export type ParamDefinition =
  | {
      key: string
      label: string
      type: 'number'
      defaultValue: number
      min?: number
      max?: number
      step?: number
    }
  | { key: string; label: string; type: 'string'; defaultValue: string }
  | {
      key: string
      label: string
      type: 'select'
      defaultValue: string
      options: Array<{ value: string; label: string }>
    }
  | { key: string; label: string; type: 'color'; defaultValue: string }

export type NodeCategory =
  | 'generator'
  | 'input'
  | 'filter'
  | 'blend'
  | 'ramp'
  | 'math'
  | 'channel'
  | 'output'

export interface NodeDefinition {
  type: string
  label: string
  category: NodeCategory
  description: string
  inputs: PortDefinition[]
  outputs: PortDefinition[]
  params: ParamDefinition[]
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
