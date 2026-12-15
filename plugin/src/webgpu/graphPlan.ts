import { PBR_MAP_LABELS, getNodeDefinition, isPbrMap, type PbrMap } from '../graph/catalog'
import { validateProject } from '../graph/validate'
import type { MaterialProject, GraphNode, ParamValues } from '../graph/types'
import { PREVIEW_NODE_TYPES } from './shaderGen'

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
  outputNodeId: string
  map: PbrMap
  outputTextureKey: string
  resolution: number
  steps: PreviewStep[]
}

export type PreviewPlanResult = { ok: true; plan: PreviewPlan } | { ok: false; error: string }

export interface PreviewMapOption {
  nodeId: string
  map: PbrMap
  label: string
}

export function textureKey(nodeId: string, portId: string): string {
  return `${nodeId}:${portId}`
}

export function getPreviewMapOutputs(project: MaterialProject): PreviewMapOption[] {
  return project.nodes.flatMap((node) => {
    if (node.type !== 'map-output') return []
    const mapValue = node.params.map
    if (typeof mapValue !== 'string' || !isPbrMap(mapValue)) return []
    return [
      {
        nodeId: node.id,
        map: mapValue,
        label: `${PBR_MAP_LABELS[mapValue]} (${node.id})`,
      },
    ]
  })
}

function findNode(project: MaterialProject, nodeId: string): GraphNode | undefined {
  return project.nodes.find((node) => node.id === nodeId)
}

export function buildPreviewPlan(
  project: MaterialProject,
  outputNodeId: string,
  resolution = PREVIEW_SIZE,
): PreviewPlanResult {
  const validationErrors = validateProject(project).filter((issue) => issue.severity === 'error')
  if (validationErrors.length > 0) {
    return {
      ok: false,
      error: `Graph validation failed: ${validationErrors[0].message}`,
    }
  }

  const outputNode = findNode(project, outputNodeId)
  if (!outputNode) {
    return { ok: false, error: `Map Output node "${outputNodeId}" was not found.` }
  }
  if (outputNode.type !== 'map-output') {
    return { ok: false, error: `Node "${outputNodeId}" is not a Map Output node.` }
  }
  const mapValue = outputNode.params.map
  if (typeof mapValue !== 'string' || !isPbrMap(mapValue)) {
    return { ok: false, error: `Map Output node "${outputNodeId}" has an invalid map setting.` }
  }
  const incoming = project.connections.find(
    (connection) =>
      connection.to.nodeId === outputNodeId && connection.to.portId === 'in',
  )
  if (!incoming) {
    return {
      ok: false,
      error: `Map Output node "${outputNodeId}" has no connected input.`,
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
    if (node.type === 'image' || node.type === 'material') {
      return {
        error: `Node "${node.id}" (${definition.label}) is not available for preview until stage 04.`,
      }
    }
    if (!PREVIEW_NODE_TYPES.has(node.type)) {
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
      outputNodeId,
      map: mapValue,
      outputTextureKey: result,
      resolution,
      steps,
    },
  }
}
