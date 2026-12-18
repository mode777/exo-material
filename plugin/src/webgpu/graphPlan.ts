import { getNodeDefinition, getNodeRegistration } from '../framework/nodeRegistry'
import {
  findOutputNode,
  getOutputNodeDefinition,
  getOutputNodeDefinitionForProject,
  getOutputSlots,
} from '../framework/outputNode'
import {
  resolveMaterialUnbundleOutput,
  resolveOutputSlotProduction,
  type MaterialProducerResolution,
} from '../framework/materialChannels'
import { validateProject } from '../graph/validate'
import { MATERIAL_PORT_KIND } from '../graph/types'
import type {
  MaterialProject,
  GraphConnection,
  GraphNode,
  ParamValues,
  PbrChannel,
} from '../graph/types'
import { isPbrMap, type PbrMap } from '../graph/catalog'

export const PREVIEW_SIZE = 256

export interface PreviewStep {
  nodeId: string
  nodeType: string
  portId: string
  inputs: Record<string, string | null>
  resolution: number
  params: ParamValues
  materialChannel?: PbrChannel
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

export function textureKey(nodeId: string, portId: string, materialChannel?: PbrChannel): string {
  return materialChannel
    ? `${nodeId}:${portId}#${materialChannel}`
    : `${nodeId}:${portId}`
}

export function stepTextureKey(
  step: Pick<PreviewStep, 'nodeId' | 'portId' | 'materialChannel'>,
): string {
  return textureKey(step.nodeId, step.portId, step.materialChannel)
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
  return getOutputSlots(outputDefinition)
    .filter((port) =>
      outputNodes.some((outputNode) => {
        const production = resolveOutputSlotProduction(project, outputNode, port)
        if (production.status === 'direct') return true
        if (production.status === 'material-connection') {
          return production.resolution.status !== 'missing'
        }
        return false
      }),
    )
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
  const slot = outputDefinition?.inputs.find((port) => port.id === map)

  const steps: PreviewStep[] = []
  const computed = new Set<string>()
  const visiting = new Set<string>()
  const resolvedAliases = new Map<string, string>()

  const fail = (error: string): PreviewPlanResult => ({ ok: false, error })
  const defaultPlan = (): PreviewPlanResult => ({
    ok: true,
    plan: {
      map,
      outputTextureKey: null,
      resolution,
      steps: [],
    },
  })

  const visit = (
    nodeId: string,
    portId: string,
    materialChannel?: PbrChannel,
  ): string | { error: string } => {
    const key = textureKey(nodeId, portId, materialChannel)
    if (computed.has(key)) return key
    const alias = resolvedAliases.get(key)
    if (alias !== undefined) return alias
    if (visiting.has(key)) return { error: 'Graph contains a cycle.' }

    const node = findNode(project, nodeId)
    if (!node) return { error: `Node "${nodeId}" does not exist.` }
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
      return { error: `Node "${node.id}" (${definition.label}) is not supported by the preview renderer.` }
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
        return { error: `Required input "${inputPort.label}" on node "${node.id}" is not connected.` }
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

  const visitResolution = (
    resolved: MaterialProducerResolution,
  ): string | { error: string } => {
    if (resolved.status === 'missing') return { error: resolved.message }
    if (resolved.status === 'texture') {
      return visit(resolved.ref.nodeId, resolved.ref.portId)
    }
    return visit(resolved.nodeId, resolved.portId, resolved.channel)
  }

  let producer: MaterialProducerResolution
  if (slot) {
    const production = resolveOutputSlotProduction(project, outputNode, slot)
    if (production.status === 'unconnected') {
      if (!slot.optional && outputDefinition) {
        return fail(
          `${outputDefinition.label} node "${outputNode.id}" has no connected ${slot.label} input.`,
        )
      }
      return defaultPlan()
    }
    if (production.status === 'direct') {
      producer = { status: 'texture', ref: production.from }
    } else if (production.resolution.status === 'missing') {
      if (!slot.optional && outputDefinition) {
        return fail(
          `${outputDefinition.label} node "${outputNode.id}" has no ${slot.label} map from its material input: ${production.resolution.message}`,
        )
      }
      return defaultPlan()
    } else {
      producer = production.resolution
    }
  } else {
    const incoming = getMaterialOutputConnection(project, map, outputNode)
    if (!incoming) {
      return defaultPlan()
    }
    producer = { status: 'texture', ref: incoming.from }
  }

  const result = visitResolution(producer)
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
