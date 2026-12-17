import { getNodeDefinition, getNodeRegistration } from '../framework/nodeRegistry'
import {
  findOutputNode,
  getOutputNodeDefinition,
  getOutputNodeDefinitionForProject,
} from '../framework/outputNode'
import { validateProject } from '../graph/validate'
import type { MaterialProject, GraphConnection, GraphNode, ParamValues } from '../graph/types'
import { isPbrMap, type PbrMap } from '../graph/catalog'

export const PREVIEW_SIZE = 256

export interface PreviewStep {
  nodeId: string
  nodeType: string
  portId: string
  inputs: Record<string, string | null>
  resolution: number
  params: ParamValues
}

export interface PreviewPlan {
  map: PbrMap
  outputTextureKey: string | null
  resolution: number
  steps: PreviewStep[]
}

export type PreviewPlanResult = { ok: true; plan: PreviewPlan } | { ok: false; error: string }

export interface PreviewMapOption {
  map: PbrMap
  label: string
}

export function textureKey(nodeId: string, portId: string): string {
  return `${nodeId}:${portId}`
}

export function findMaterialOutput(project: MaterialProject): GraphNode | undefined {
  return findOutputNode(project)
}

export function getMaterialOutputConnection(
  project: MaterialProject,
  map: PbrMap,
  outputNode: GraphNode | undefined = findMaterialOutput(project),
): GraphConnection | undefined {
  if (!outputNode) return undefined
  return project.connections.find(
    (connection) => connection.to.nodeId === outputNode.id && connection.to.portId === map,
  )
}

export function getPreviewMapOutputs(project: MaterialProject): PreviewMapOption[] {
  const outputNodes = project.nodes.filter(
    (node) => Boolean(getNodeDefinition(node.type)?.outputNode),
  )
  if (outputNodes.length === 0) return []
  const outputDefinition = getOutputNodeDefinitionForProject(project)
  if (!outputDefinition) return []
  const outputIds = new Set(outputNodes.map((node) => node.id))
  const connectedPorts = new Set(
    project.connections
      .filter((connection) => outputIds.has(connection.to.nodeId))
      .map((connection) => connection.to.portId),
  )
  return outputDefinition.inputs
    .filter((port) => connectedPorts.has(port.id))
    .map((port) => ({ map: port.id, label: port.label }))
}

function findNode(project: MaterialProject, nodeId: string): GraphNode | undefined {
  return project.nodes.find((node) => node.id === nodeId)
}

function missingOutputNodeMessage(): string {
  const outputDefinition = getOutputNodeDefinition()
  return outputDefinition ? `Graph has no ${outputDefinition.label} node.` : 'Graph has no output node.'
}

export function buildPreviewPlan(
  project: MaterialProject,
  map: PbrMap,
  resolution = PREVIEW_SIZE,
): PreviewPlanResult {
  if (!isPbrMap(map)) {
    return { ok: false, error: `Unknown PBR map "${String(map)}".` }
  }

  const validationErrors = validateProject(project).filter((issue) => issue.severity === 'error')
  if (validationErrors.length > 0) {
    return {
      ok: false,
      error: `Graph validation failed: ${validationErrors[0].message}`,
    }
  }

  const outputNode = findMaterialOutput(project)
  if (!outputNode) {
    return { ok: false, error: missingOutputNodeMessage() }
  }
  const outputDefinition = getOutputNodeDefinitionForProject(project)
  const incoming = getMaterialOutputConnection(project, map, outputNode)
  if (!incoming) {
    const slot = outputDefinition?.inputs.find((port) => port.id === map)
    if (slot && !slot.optional && outputDefinition) {
      return {
        ok: false,
        error: `${outputDefinition.label} node "${outputNode.id}" has no connected ${slot.label} input.`,
      }
    }
    return {
      ok: true,
      plan: {
        map,
        outputTextureKey: null,
        resolution,
        steps: [],
      },
    }
  }

  const steps: PreviewStep[] = []
  const computed = new Set<string>()
  const visiting = new Set<string>()

  const fail = (error: string): PreviewPlanResult => ({ ok: false, error })

  const visit = (nodeId: string, portId: string): string | { error: string } => {
    const key = textureKey(nodeId, portId)
    if (computed.has(key)) return key
    if (visiting.has(key)) return { error: 'Graph contains a cycle.' }

    const node = findNode(project, nodeId)
    if (!node) return { error: `Node "${nodeId}" does not exist.` }
    const definition = getNodeDefinition(node.type)
    if (!definition) return { error: `Unknown node type "${node.type}".` }
    const registration = getNodeRegistration(node.type)
    if (!registration || (!registration.source && !registration.shader)) {
      return { error: `Node "${node.id}" (${definition.label}) is not supported by the preview renderer.` }
    }
    if (!definition.outputs.some((port) => port.id === portId)) {
      return { error: `Node "${node.id}" has no output port "${portId}".` }
    }

    visiting.add(key)
    const inputs: Record<string, string | null> = {}
    for (const inputPort of definition.inputs) {
      const connection = project.connections.find(
        (candidate) =>
          candidate.to.nodeId === node.id && candidate.to.portId === inputPort.id,
      )
      if (!connection) {
        if (inputPort.optional) {
          inputs[inputPort.id] = null
          continue
        }
        return { error: `Required input "${inputPort.label}" on node "${node.id}" is not connected.` }
      }
      const source = visit(connection.from.nodeId, connection.from.portId)
      if (typeof source !== 'string') return source
      inputs[inputPort.id] = source
    }
    visiting.delete(key)

    steps.push({
      nodeId: node.id,
      nodeType: node.type,
      portId,
      inputs,
      resolution,
      params: { ...node.params },
    })
    computed.add(key)
    return key
  }

  const result = visit(incoming.from.nodeId, incoming.from.portId)
  if (typeof result !== 'string') return fail(result.error)

  return {
    ok: true,
    plan: {
      map,
      outputTextureKey: result,
      resolution,
      steps,
    },
  }
}
