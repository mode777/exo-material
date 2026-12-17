import { getNodeDefinition, getNodeRegistration } from '../framework/nodeRegistry'
import { getTextureOutputPorts } from '../graph/catalog'
import type { MaterialProject } from '../graph/types'
import { textureKey, type PreviewStep } from './graphPlan'

export const NODE_PREVIEW_SIZE = 128

export interface NodePreviewOutput {
  portId: string
  textureKey: string
}

export type NodePreviewPlanResult =
  | {
      ok: true
      outputs: NodePreviewOutput[]
      steps: PreviewStep[]
      resolution: number
    }
  | { ok: false; error: string }

export function buildNodePreviewPlan(
  project: MaterialProject,
  nodeId: string,
  resolution = NODE_PREVIEW_SIZE,
): NodePreviewPlanResult {
  const targetNode = project.nodes.find((node) => node.id === nodeId)
  if (!targetNode) {
    return { ok: false, error: `Node "${nodeId}" does not exist.` }
  }
  const targetDefinition = getNodeDefinition(targetNode.type)
  if (!targetDefinition) {
    return { ok: false, error: `Unknown node type "${targetNode.type}".` }
  }
  const targetPorts = getTextureOutputPorts(targetDefinition)
  if (targetPorts.length === 0) {
    return {
      ok: false,
      error: `Node "${targetNode.id}" (${targetDefinition.label}) has no texture output to preview.`,
    }
  }

  const steps: PreviewStep[] = []
  const computed = new Set<string>()
  const visiting = new Set<string>()

  const fail = (error: string): NodePreviewPlanResult => ({ ok: false, error })

  const visit = (visitedNodeId: string, portId: string): string | { error: string } => {
    const key = textureKey(visitedNodeId, portId)
    if (computed.has(key)) return key
    if (visiting.has(key)) return { error: 'Graph contains a cycle.' }

    const node = project.nodes.find((candidate) => candidate.id === visitedNodeId)
    if (!node) return { error: `Node "${visitedNodeId}" does not exist.` }
    const definition = getNodeDefinition(node.type)
    if (!definition) return { error: `Unknown node type "${node.type}".` }
    const registration = getNodeRegistration(node.type)
    if (!registration || (!registration.source && !registration.shader)) {
      return {
        error: `Node "${node.id}" (${definition.label}) is not supported by the preview renderer.`,
      }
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
        return {
          error: `Required input "${inputPort.label}" on node "${node.id}" is not connected.`,
        }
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

  const outputs: NodePreviewOutput[] = []
  for (const port of targetPorts) {
    const result = visit(targetNode.id, port.id)
    if (typeof result !== 'string') return fail(result.error)
    outputs.push({ portId: port.id, textureKey: result })
  }

  return {
    ok: true,
    outputs,
    steps,
    resolution,
  }
}
