import {
  MAP_OUTPUT_KINDS,
  PBR_MAP_LABELS,
  findPort,
  getNodeDefinition,
  isPbrMap,
} from './catalog'
import type {
  GraphConnection,
  GraphNode,
  MaterialProject,
  PortRef,
} from './types'
import { PROJECT_SCHEMA_VERSION } from './types'

export type ValidationSeverity = 'error' | 'warning'

export interface ValidationIssue {
  severity: ValidationSeverity
  code: string
  message: string
  nodeId?: string
  connectionId?: string
}

function makeIssue(
  severity: ValidationSeverity,
  code: string,
  message: string,
  extra: { nodeId?: string; connectionId?: string } = {},
): ValidationIssue {
  return { severity, code, message, ...extra }
}

function findNode(project: MaterialProject, nodeId: string): GraphNode | undefined {
  return project.nodes.find((node) => node.id === nodeId)
}

function sameEndpoint(a: PortRef, b: PortRef): boolean {
  return a.nodeId === b.nodeId && a.portId === b.portId
}

function sameConnection(connection: GraphConnection, from: PortRef, to: PortRef): boolean {
  return sameEndpoint(connection.from, from) && sameEndpoint(connection.to, to)
}

/**
 * Validate endpoint existence, port direction and data-kind compatibility for
 * a single connection, without checking duplicates or cycles.
 */
export function portConnectionError(
  project: MaterialProject,
  from: PortRef,
  to: PortRef,
): string | null {
  const sourceNode = findNode(project, from.nodeId)
  if (!sourceNode) return `Source node "${from.nodeId}" does not exist.`
  const targetNode = findNode(project, to.nodeId)
  if (!targetNode) return `Target node "${to.nodeId}" does not exist.`

  const sourceDefinition = getNodeDefinition(sourceNode.type)
  if (!sourceDefinition) return `Source node type "${sourceNode.type}" is not supported.`
  const targetDefinition = getNodeDefinition(targetNode.type)
  if (!targetDefinition) return `Target node type "${targetNode.type}" is not supported.`

  const sourcePort = findPort(sourceDefinition, 'output', from.portId)
  if (!sourcePort) return `Node "${sourceNode.id}" has no output port "${from.portId}".`
  const targetPort = findPort(targetDefinition, 'input', to.portId)
  if (!targetPort) return `Node "${targetNode.id}" has no input port "${to.portId}".`

  if (sourcePort.kind === 'any') {
    return `Output port "${from.portId}" has no concrete data kind.`
  }

  if (targetPort.kind === 'any') {
    if (targetNode.type === 'map-output' && to.portId === 'in') {
      const mapValue = targetNode.params.map
      if (typeof mapValue !== 'string' || !isPbrMap(mapValue)) {
        return `Map Output node "${targetNode.id}" has an invalid map setting.`
      }
      const expected = MAP_OUTPUT_KINDS[mapValue]
      if (sourcePort.kind !== expected) {
        return `Map output "${PBR_MAP_LABELS[mapValue]}" expects a ${expected} input but received ${sourcePort.kind}.`
      }
    }
    return null
  }

  if (sourcePort.kind !== targetPort.kind) {
    return `Cannot connect ${sourcePort.kind} output "${sourcePort.label}" to ${targetPort.kind} input "${targetPort.label}".`
  }
  return null
}

function reachable(project: MaterialProject, startNodeId: string, targetNodeId: string): boolean {
  const adjacency = new Map<string, Set<string>>()
  for (const connection of project.connections) {
    const targets = adjacency.get(connection.from.nodeId) ?? new Set<string>()
    targets.add(connection.to.nodeId)
    adjacency.set(connection.from.nodeId, targets)
  }
  const stack = [startNodeId]
  const visited = new Set<string>()
  while (stack.length > 0) {
    const current = stack.pop()!
    if (current === targetNodeId) return true
    if (visited.has(current)) continue
    visited.add(current)
    for (const next of adjacency.get(current) ?? []) stack.push(next)
  }
  return false
}

export function wouldCreateCycle(
  project: MaterialProject,
  sourceNodeId: string,
  targetNodeId: string,
): boolean {
  if (sourceNodeId === targetNodeId) return true
  return reachable(project, targetNodeId, sourceNodeId)
}

export function checkNewConnection(
  project: MaterialProject,
  from: PortRef,
  to: PortRef,
): string | null {
  const portError = portConnectionError(project, from, to)
  if (portError) return portError
  if (project.connections.some((connection) => sameConnection(connection, from, to))) {
    return 'Connection already exists.'
  }
  if (wouldCreateCycle(project, from.nodeId, to.nodeId)) {
    return 'Connection would create a cycle.'
  }
  return null
}

function paramError(node: GraphNode): string | null {
  const definition = getNodeDefinition(node.type)
  if (!definition) return null
  for (const param of definition.params) {
    const value = node.params[param.key]
    if (param.type === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return `Parameter "${param.label}" must be a finite number.`
      }
      if (param.min !== undefined && value < param.min) {
        return `Parameter "${param.label}" must be at least ${param.min}.`
      }
      if (param.max !== undefined && value > param.max) {
        return `Parameter "${param.label}" must be at most ${param.max}.`
      }
    } else if (param.type === 'select') {
      if (typeof value !== 'string' || !param.options.some((option) => option.value === value)) {
        return `Parameter "${param.label}" has an invalid value.`
      }
    } else if (param.type === 'color') {
      if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) {
        return `Parameter "${param.label}" must be a #rrggbb color.`
      }
    } else if (typeof value !== 'string') {
      return `Parameter "${param.label}" must be a string.`
    }
  }
  return null
}

export function validateProject(project: MaterialProject): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const add = (
    severity: ValidationSeverity,
    code: string,
    message: string,
    extra?: { nodeId?: string; connectionId?: string },
  ) => {
    issues.push(makeIssue(severity, code, message, extra))
  }

  if (project.schemaVersion !== PROJECT_SCHEMA_VERSION) {
    add(
      'error',
      'invalid-schema-version',
      `Unsupported project schema version ${String(project.schemaVersion)}; expected ${PROJECT_SCHEMA_VERSION}.`,
    )
  }

  if (!['1k', '2k', '4k'].includes(project.exportSettings.resolution)) {
    add('error', 'invalid-export-settings', 'Export resolution must be 1k, 2k or 4k.')
  }
  if (!['png', 'jpg'].includes(project.exportSettings.format)) {
    add('error', 'invalid-export-settings', 'Export format must be png or jpg.')
  }
  if (
    typeof project.exportSettings.jpgQuality !== 'number' ||
    !Number.isFinite(project.exportSettings.jpgQuality) ||
    project.exportSettings.jpgQuality < 0 ||
    project.exportSettings.jpgQuality > 1
  ) {
    add('error', 'invalid-export-settings', 'JPG quality must be a number between 0 and 1.')
  }

  const nodeIds = new Set<string>()
  const mapOutputs = new Map<string, string>()
  let mapOutputCount = 0

  for (const node of project.nodes) {
    if (nodeIds.has(node.id)) {
      add('error', 'duplicate-node-id', `Duplicate node id "${node.id}".`, { nodeId: node.id })
    }
    nodeIds.add(node.id)

    if (!Number.isFinite(node.x) || !Number.isFinite(node.y)) {
      add('error', 'invalid-node-position', `Node "${node.id}" has an invalid position.`, {
        nodeId: node.id,
      })
    }

    const definition = getNodeDefinition(node.type)
    if (!definition) {
      add('error', 'unknown-node-type', `Node "${node.id}" has unknown type "${node.type}".`, {
        nodeId: node.id,
      })
      continue
    }

    const error = paramError(node)
    if (error) {
      add('error', 'invalid-param', `Node "${node.id}" (${definition.label}): ${error}`, {
        nodeId: node.id,
      })
    }

    if (node.type === 'map-output') {
      mapOutputCount += 1
      const mapValue = node.params.map
      if (typeof mapValue === 'string' && isPbrMap(mapValue)) {
        const existing = mapOutputs.get(mapValue)
        if (existing) {
          add(
            'error',
            'duplicate-map-output',
            `Map output "${PBR_MAP_LABELS[mapValue]}" is configured by more than one node ("${existing}" and "${node.id}").`,
            { nodeId: node.id },
          )
        } else {
          mapOutputs.set(mapValue, node.id)
        }
      }
    }
  }

  if (mapOutputCount === 0) {
    add('error', 'missing-map-output', 'Graph has no Map Output node.')
  }

  const connectionIds = new Set<string>()
  const endpointPairs = new Set<string>()
  const incomingCounts = new Map<string, number>()

  for (const connection of project.connections) {
    if (connectionIds.has(connection.id)) {
      add('error', 'duplicate-connection-id', `Duplicate connection id "${connection.id}".`, {
        connectionId: connection.id,
      })
    }
    connectionIds.add(connection.id)

    const targetKey = `${connection.to.nodeId}:${connection.to.portId}`
    incomingCounts.set(targetKey, (incomingCounts.get(targetKey) ?? 0) + 1)

    const pairKey = `${connection.from.nodeId}:${connection.from.portId}->${connection.to.nodeId}:${connection.to.portId}`
    if (endpointPairs.has(pairKey)) {
      add('error', 'duplicate-connection', 'The same connection is defined more than once.', {
        connectionId: connection.id,
      })
    }
    endpointPairs.add(pairKey)

    const portError = portConnectionError(project, connection.from, connection.to)
    if (portError) {
      add('error', 'invalid-connection', portError, { connectionId: connection.id })
    }
  }

  for (const node of project.nodes) {
    const definition = getNodeDefinition(node.type)
    if (!definition) continue
    for (const input of definition.inputs) {
      const key = `${node.id}:${input.id}`
      const count = incomingCounts.get(key) ?? 0
      if (count === 0 && !input.optional) {
        add(
          'error',
          'missing-required-input',
          `Required input "${input.label}" on node "${node.id}" (${definition.label}) is not connected.`,
          { nodeId: node.id },
        )
      }
      if (count > 1) {
        add(
          'error',
          'multiple-input-connections',
          `Input "${input.label}" on node "${node.id}" (${definition.label}) has multiple connections.`,
          { nodeId: node.id },
        )
      }
    }
  }

  const adjacency = new Map<string, string[]>()
  for (const connection of project.connections) {
    if (!nodeIds.has(connection.from.nodeId) || !nodeIds.has(connection.to.nodeId)) continue
    const targets = adjacency.get(connection.from.nodeId) ?? []
    targets.push(connection.to.nodeId)
    adjacency.set(connection.from.nodeId, targets)
  }
  const state = new Map<string, 'visiting' | 'done'>()
  let cycleFound = false
  const visit = (nodeId: string): void => {
    if (cycleFound) return
    const current = state.get(nodeId)
    if (current === 'visiting') {
      cycleFound = true
      return
    }
    if (current === 'done') return
    state.set(nodeId, 'visiting')
    for (const next of adjacency.get(nodeId) ?? []) visit(next)
    state.set(nodeId, 'done')
  }
  for (const node of project.nodes) {
    visit(node.id)
    if (cycleFound) break
  }
  if (cycleFound) {
    add('error', 'cycle', 'Graph contains a cycle.')
  }

  return issues
}
