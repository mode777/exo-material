import { getDefaultOutputDefinition, findOutputSlot, getRegisteredOutputSlots } from '../framework/outputNode'
import { resolvePortKind } from '../framework/nodeUtils'
import { getNodeDefinition as getRegisteredNodeDefinition, listNodeDefinitions } from '../framework/nodeRegistry'
import { PROJECT_SCHEMA_VERSION } from './types'
import type {
  ExportSettings,
  GraphNode,
  MaterialProject,
  NodeDefinition,
  ParamValues,
  PortDefinition,
  PortKind,
  RgbaColor,
} from './types'

export type { RgbaColor } from './types'

export type PbrMap = string

function liveArray<T>(read: () => T[]): readonly T[] {
  return new Proxy([] as T[], {
    get(_target, property) {
      const values = read()
      const value = Reflect.get(values, property)
      return typeof value === 'function' ? value.bind(values) : value
    },
    has(_target, property) {
      return property in read()
    },
    ownKeys() {
      return Reflect.ownKeys(read())
    },
    getOwnPropertyDescriptor(_target, property) {
      return Reflect.getOwnPropertyDescriptor(read(), property)
    },
  })
}

function liveRecord<T>(read: (key: string) => T): Record<string, T> {
  return new Proxy({} as Record<string, T>, {
    get(_target, property) {
      if (typeof property !== 'string') return undefined
      return read(property)
    },
    has(_target, property) {
      return typeof property === 'string' && read(property) !== undefined
    },
    ownKeys() {
      return [...new Set(getRegisteredOutputSlots().map((port) => port.id))]
    },
    getOwnPropertyDescriptor(_target, property) {
      if (typeof property !== 'string') return undefined
      const value = read(property)
      if (value === undefined) return undefined
      return { configurable: true, enumerable: true, value }
    },
  })
}

export const PBR_MAPS: readonly PbrMap[] = liveArray(() =>
  getRegisteredOutputSlots().map((port) => port.id),
)

export const PBR_MAP_LABELS: Record<PbrMap, string> = liveRecord((slotId) => {
  return findOutputSlot(slotId)?.label ?? slotId
})

export const MAP_OUTPUT_KINDS: Record<PbrMap, PortKind> = liveRecord((slotId) => {
  const kind = findOutputSlot(slotId)?.kind
  return kind === 'color' || kind === 'normal' ? kind : 'gray'
})

export const DEFAULT_MAP_RGBA: Record<PbrMap, RgbaColor> = liveRecord((slotId) => {
  return findOutputSlot(slotId)?.defaultRgba ?? [255, 255, 255, 255]
})

export const NODE_DEFINITIONS: readonly NodeDefinition[] = liveArray(() =>
  listNodeDefinitions(),
)

const DEFAULT_EXPORT_SETTINGS: ExportSettings = {
  resolution: '2k',
  format: 'jpg',
  jpgQuality: 0.9,
}

export function getNodeDefinition(type: string): NodeDefinition | undefined {
  return getRegisteredNodeDefinition(type)
}

export function defaultParams(definition: NodeDefinition): ParamValues {
  const params: ParamValues = {}
  for (const param of definition.params) params[param.key] = param.defaultValue
  return params
}

export function createDefaultExportSettings(): ExportSettings {
  return { ...DEFAULT_EXPORT_SETTINGS }
}

export function createEmptyProject(): MaterialProject {
  const definition = getDefaultOutputDefinition()
  if (!definition?.outputNode?.defaultOnBlank) {
    return {
      schemaVersion: PROJECT_SCHEMA_VERSION,
      nodes: [],
      connections: [],
      exportSettings: createDefaultExportSettings(),
    }
  }
  const position = definition.outputNode.defaultOnBlank
  const node: GraphNode = {
    id: 'node-1',
    type: definition.type,
    x: position.x,
    y: position.y,
    params: defaultParams(definition),
  }
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    nodes: [node],
    connections: [],
    exportSettings: createDefaultExportSettings(),
  }
}

export function isPbrMap(value: string): value is PbrMap {
  return Boolean(findOutputSlot(value))
}

export function expectedOutputKind(map: PbrMap): PortKind {
  const kind = findOutputSlot(map)?.kind
  return kind === 'color' || kind === 'normal' ? kind : 'gray'
}

export function findPort(
  definition: NodeDefinition,
  direction: 'input' | 'output',
  portId: string,
): PortDefinition | undefined {
  return (direction === 'input' ? definition.inputs : definition.outputs).find(
    (port) => port.id === portId,
  )
}

const TEXTURE_OUTPUT_KINDS: ReadonlySet<PortKind> = new Set([
  'color',
  'gray',
  'normal',
])

export function getTextureOutputPorts(
  definition: NodeDefinition,
  params: ParamValues = defaultParams(definition),
): PortDefinition[] {
  return definition.outputs.filter((port) =>
    TEXTURE_OUTPUT_KINDS.has(resolvePortKind(port, params, definition) as PortKind),
  )
}

export function isPreviewableDefinition(
  definition: NodeDefinition,
  params?: ParamValues,
): boolean {
  return getTextureOutputPorts(definition, params).length > 0
}
