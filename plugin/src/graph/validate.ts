import { listNodeDefinitions } from '../framework/nodeRegistry'
import { resolvePortKind } from '../framework/nodeUtils'
import { findPort, getNodeDefinition } from './catalog'
import type {
  GraphConnection,
  GraphNode,
  MaterialProject,
  PortRef,
} from './types'
import { MATERIAL_PORT_KIND, PROJECT_SCHEMA_VERSION } from './types'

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

  const sourceKind = resolvePortKind(sourcePort, sourceNode.params, sourceDefinition)
  const targetKind = resolvePortKind(targetPort, targetNode.params, targetDefinition)
  if (sourceKind === 'any') {
    return `Output port "${from.portId}" has no concrete data kind.`
  }

  if (sourceKind !== targetKind) {
    return `Cannot connect ${sourceKind} output "${sourcePort.label}" to ${targetKind} input "${targetPort.label}".`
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
  let outputNodeCount = 0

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

    if (definition.outputNode) {
      outputNodeCount += 1
      if (definition.outputNode.singleton && outputNodeCount > 1) {
        add(
          'error',
          definition.outputNode.duplicateCode,
          `Duplicate ${definition.label} node "${node.id}"; a graph may contain only one ${definition.label} node.`,
          { nodeId: node.id },
        )
      }
    }
  }

  if (outputNodeCount === 0) {
    const outputDefinition = listNodeDefinitions().find((definition) => definition.outputNode)
    if (outputDefinition?.outputNode) {
      add(
        'error',
        outputDefinition.outputNode.missingCode,
        `Graph has no ${outputDefinition.label} node.`,
      )
    } else {
      add('error', 'missing-output-node', 'Graph has no output node.')
    }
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
    const countFor = (portId: string): number => incomingCounts.get(`${node.id}:${portId}`) ?? 0
    const materialSatisfiedInputIds = new Set<string>()
    const inputKinds = new Map(
      definition.inputs.map((input) => [input.id, resolvePortKind(input, node.params, definition)]),
    )
    for (const input of definition.inputs) {
      if (inputKinds.get(input.id) !== MATERIAL_PORT_KIND || countFor(input.id) === 0) continue
      const bindingValues = new Set(Object.values(input.materialChannels ?? {}))
      const boundInputs = definition.inputs.filter(
        (candidate) =>
          inputKinds.get(candidate.id) !== MATERIAL_PORT_KIND && bindingValues.has(candidate.id),
      )
      for (const boundInput of boundInputs) materialSatisfiedInputIds.add(boundInput.id)
      const conflictCandidates =
        boundInputs.length > 0
          ? boundInputs
          : definition.inputs.filter(
              (candidate) => inputKinds.get(candidate.id) !== MATERIAL_PORT_KIND,
            )
      const conflicts = conflictCandidates.filter((candidate) => countFor(candidate.id) > 0)
      if (conflicts.length > 0) {
        add(
          'error',
          'material-input-conflict',
          `Node "${node.id}" (${definition.label}) cannot connect both its ${input.label} input and individual map inputs (${conflicts
            .map((candidate) => candidate.label)
            .join(', ')}). Disconnect either the ${input.label} input or the direct map connections.`,
          { nodeId: node.id },
        )
      }
    }
    for (const input of definition.inputs) {
      const key = `${node.id}:${input.id}`
      const count = incomingCounts.get(key) ?? 0
      if (count === 0 && !input.optional) {
        if (
          inputKinds.get(input.id) !== MATERIAL_PORT_KIND &&
          materialSatisfiedInputIds.has(input.id)
        ) {
          continue
        }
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
