import { getNodeDefinition, getNodeRegistration } from '../framework/nodeRegistry'
import { resolveMaterialUnbundleOutput } from '../framework/materialChannels'
import { getTextureOutputPorts } from '../graph/catalog'
import { MATERIAL_PORT_KIND } from '../graph/types'
import type { MaterialProject, PbrChannel } from '../graph/types'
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
  const targetPorts = getTextureOutputPorts(targetDefinition, targetNode.params)
  if (targetPorts.length === 0) {
    return {
      ok: false,
      error: `Node "${targetNode.id}" (${targetDefinition.label}) has no texture output to preview.`,
    }
  }

  const steps: PreviewStep[] = []
  const computed = new Set<string>()
  const visiting = new Set<string>()
  const resolvedAliases = new Map<string, string>()

  const fail = (error: string): NodePreviewPlanResult => ({ ok: false, error })

  const visit = (
    visitedNodeId: string,
    portId: string,
    materialChannel?: PbrChannel,
  ): string | { error: string } => {
    const key = textureKey(visitedNodeId, portId, materialChannel)
    if (computed.has(key)) return key
    const alias = resolvedAliases.get(key)
    if (alias !== undefined) return alias
    if (visiting.has(key)) return { error: 'Graph contains a cycle.' }

    const node = project.nodes.find((candidate) => candidate.id === visitedNodeId)
    if (!node) return { error: `Node "${visitedNodeId}" does not exist.` }
    const definition = getNodeDefinition(node.type)
    if (!definition) return { error: `Unknown node type "${node.type}".` }
    const outputPort = definition.outputs.find((port) => port.id === portId)
    if (!outputPort) return { error: `Node "${node.id}" has no output port "${portId}".` }

    if (materialChannel) {
      const registration = getNodeRegistration(node.type)
      if (!registration?.materialSource) {
        return {
          error: `Node "${node.id}" (${definition.label}) does not provide material channel "${materialChannel}".`,
        }
      }
      visiting.add(key)
      steps.push({
        nodeId: node.id,
        nodeType: node.type,
        portId,
        materialChannel,
        inputs: {},
        resolution,
        params: { ...node.params },
      })
      visiting.delete(key)
      computed.add(key)
      return key
    }

    const unbundle = resolveMaterialUnbundleOutput(project, node.id, portId)
    if (unbundle) {
      visiting.add(key)
      const resolved = unbundle.resolution
      if (resolved.status === 'missing') {
        visiting.delete(key)
        return { error: resolved.message }
      }
      const result =
        resolved.status === 'texture'
          ? visit(resolved.ref.nodeId, resolved.ref.portId)
          : visit(resolved.nodeId, resolved.portId, resolved.channel)
      visiting.delete(key)
      if (typeof result !== 'string') return result
      resolvedAliases.set(key, result)
      return result
    }

    if (outputPort.kind === MATERIAL_PORT_KIND) {
      return {
        error: `Material output port "${outputPort.label}" on node "${node.id}" requires a material channel.`,
      }
    }

    const registration = getNodeRegistration(node.type)
    if (!registration || (!registration.source && !registration.shader)) {
      return {
        error: `Node "${node.id}" (${definition.label}) is not supported by the preview renderer.`,
      }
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
        visiting.delete(key)
        return {
          error: `Required input "${inputPort.label}" on node "${node.id}" is not connected.`,
        }
      }
      const source = visit(connection.from.nodeId, connection.from.portId)
      if (typeof source !== 'string') {
        visiting.delete(key)
        return source
      }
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
