import { createEmptyProject, defaultParams, getNodeDefinition } from './catalog'
import { checkNewConnection } from './validate'
import type {
  ExportSettings,
  GraphConnection,
  GraphNode,
  MaterialProject,
  ParamValue,
  PortRef,
} from './types'
import { PROJECT_SCHEMA_VERSION } from './types'

export type ParseProjectResult =
  | { ok: true; project: MaterialProject }
  | { ok: false; error: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isParamValue(value: unknown): value is ParamValue {
  return typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))
}

export function parseProjectText(text: string): ParseProjectResult {
  if (text.trim() === '') return { ok: true, project: createEmptyProject() }

  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (error) {
    return {
      ok: false,
      error: `Material project is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
  if (!isRecord(raw)) return { ok: false, error: 'Material project must be a JSON object.' }
  if (raw.schemaVersion !== PROJECT_SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Unsupported material project schemaVersion "${String(raw.schemaVersion)}"; expected ${PROJECT_SCHEMA_VERSION}.`,
    }
  }
  if (!Array.isArray(raw.nodes)) {
    return { ok: false, error: 'Material project "nodes" must be an array.' }
  }
  if (!Array.isArray(raw.connections)) {
    return { ok: false, error: 'Material project "connections" must be an array.' }
  }

  const nodes: GraphNode[] = []
  for (const [index, item] of raw.nodes.entries()) {
    if (!isRecord(item)) return { ok: false, error: `Node ${index} must be an object.` }
    if (typeof item.id !== 'string' || item.id.length === 0) {
      return { ok: false, error: `Node ${index} must have a non-empty string id.` }
    }
    if (typeof item.type !== 'string' || item.type.length === 0) {
      return { ok: false, error: `Node "${item.id}" must have a non-empty string type.` }
    }
    if (typeof item.x !== 'number' || !Number.isFinite(item.x)) {
      return { ok: false, error: `Node "${item.id}" must have a finite numeric x.` }
    }
    if (typeof item.y !== 'number' || !Number.isFinite(item.y)) {
      return { ok: false, error: `Node "${item.id}" must have a finite numeric y.` }
    }
    if (item.params !== undefined && !isRecord(item.params)) {
      return { ok: false, error: `Node "${item.id}" params must be an object.` }
    }
    const definition = getNodeDefinition(item.type)
    const params = definition ? defaultParams(definition) : {}
    if (isRecord(item.params)) {
      for (const [key, value] of Object.entries(item.params)) {
        if (!isParamValue(value)) {
          return {
            ok: false,
            error: `Node "${item.id}" parameter "${key}" must be a finite number or string.`,
          }
        }
        params[key] = value
      }
    }
    nodes.push({ id: item.id, type: item.type, x: item.x, y: item.y, params })
  }

  const connections: GraphConnection[] = []
  for (const [index, item] of raw.connections.entries()) {
    if (!isRecord(item)) return { ok: false, error: `Connection ${index} must be an object.` }
    if (typeof item.id !== 'string' || item.id.length === 0) {
      return { ok: false, error: `Connection ${index} must have a non-empty string id.` }
    }
    if (!isRecord(item.from) || !isRecord(item.to)) {
      return { ok: false, error: `Connection "${item.id}" must have from and to endpoints.` }
    }
    const from = item.from
    const to = item.to
    if (
      typeof from.nodeId !== 'string' ||
      typeof from.portId !== 'string' ||
      typeof to.nodeId !== 'string' ||
      typeof to.portId !== 'string'
    ) {
      return {
        ok: false,
        error: `Connection "${item.id}" endpoints must have string nodeId and portId.`,
      }
    }
    connections.push({
      id: item.id,
      from: { nodeId: from.nodeId, portId: from.portId },
      to: { nodeId: to.nodeId, portId: to.portId },
    })
  }

  const settingsRaw = raw.exportSettings
  if (!isRecord(settingsRaw)) {
    return { ok: false, error: 'Material project "exportSettings" must be an object.' }
  }
  const resolution = settingsRaw.resolution
  const format = settingsRaw.format
  const jpgQuality = settingsRaw.jpgQuality
  if (resolution !== '1k' && resolution !== '2k' && resolution !== '4k') {
    return { ok: false, error: 'Export resolution must be 1k, 2k or 4k.' }
  }
  if (format !== 'png' && format !== 'jpg') {
    return { ok: false, error: 'Export format must be png or jpg.' }
  }
  if (typeof jpgQuality !== 'number' || !Number.isFinite(jpgQuality) || jpgQuality < 0 || jpgQuality > 1) {
    return { ok: false, error: 'JPG quality must be a number between 0 and 1.' }
  }

  const exportSettings: ExportSettings = { resolution, format, jpgQuality }
  return { ok: true, project: { schemaVersion: PROJECT_SCHEMA_VERSION, nodes, connections, exportSettings } }
}

export function serializeProject(project: MaterialProject): string {
  return `${JSON.stringify(project, null, 2)}\n`
}

function nextId(prefix: string, ids: string[]): string {
  let max = 0
  for (const id of ids) {
    const match = new RegExp(`^${prefix}-(\\d+)$`).exec(id)
    if (match) max = Math.max(max, Number(match[1]))
  }
  return `${prefix}-${max + 1}`
}

export function addNode(
  project: MaterialProject,
  type: string,
  position?: { x: number; y: number },
): MaterialProject {
  const definition = getNodeDefinition(type)
  if (!definition) throw new Error(`Unknown node type "${type}".`)
  const index = project.nodes.length
  const x = position?.x ?? 60 + (index % 4) * 260
  const y = position?.y ?? 60 + Math.floor(index / 4) * 190
  const node: GraphNode = {
    id: nextId('node', project.nodes.map((item) => item.id)),
    type,
    x,
    y,
    params: defaultParams(definition),
  }
  return { ...project, nodes: [...project.nodes, node] }
}

export function removeNode(project: MaterialProject, nodeId: string): MaterialProject {
  return {
    ...project,
    nodes: project.nodes.filter((node) => node.id !== nodeId),
    connections: project.connections.filter(
      (connection) =>
        connection.from.nodeId !== nodeId && connection.to.nodeId !== nodeId,
    ),
  }
}

export function moveNode(
  project: MaterialProject,
  nodeId: string,
  x: number,
  y: number,
): MaterialProject {
  return {
    ...project,
    nodes: project.nodes.map((node) =>
      node.id === nodeId ? { ...node, x, y } : node,
    ),
  }
}

export function updateNodeParams(
  project: MaterialProject,
  nodeId: string,
  patch: Record<string, ParamValue>,
): MaterialProject {
  return {
    ...project,
    nodes: project.nodes.map((node) =>
      node.id === nodeId ? { ...node, params: { ...node.params, ...patch } } : node,
    ),
  }
}

export type AddConnectionResult =
  | { ok: true; project: MaterialProject; connection: GraphConnection }
  | { ok: false; error: string }

export function addConnection(
  project: MaterialProject,
  from: PortRef,
  to: PortRef,
): AddConnectionResult {
  const error = checkNewConnection(project, from, to)
  if (error) return { ok: false, error }
  const connection: GraphConnection = {
    id: nextId('connection', project.connections.map((item) => item.id)),
    from: { ...from },
    to: { ...to },
  }
  const connections = project.connections.filter(
    (item) => item.to.nodeId !== to.nodeId || item.to.portId !== to.portId,
  )
  return { ok: true, project: { ...project, connections: [...connections, connection] }, connection }
}

export function removeConnection(
  project: MaterialProject,
  connectionId: string,
): MaterialProject {
  return {
    ...project,
    connections: project.connections.filter((connection) => connection.id !== connectionId),
  }
}

export function updateExportSettings(
  project: MaterialProject,
  patch: Partial<ExportSettings>,
): MaterialProject {
  const next: ExportSettings = { ...project.exportSettings, ...patch }
  return {
    ...project,
    exportSettings: {
      resolution: next.resolution,
      format: next.format,
      jpgQuality: Math.min(1, Math.max(0, next.jpgQuality)),
    },
  }
}
