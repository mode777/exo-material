import {
  PBR_MAPS,
  PBR_MAP_LABELS,
  getNodeDefinition,
  isPbrMap,
  type PbrMap,
} from '../graph/catalog'
import { validateProject } from '../graph/validate'
import type { MaterialProject, GraphConnection, GraphNode, ParamValues } from '../graph/types'
import { PREVIEW_NODE_TYPES } from './shaderGen'

export const PREVIEW_SIZE = 256
export const SOURCE_NODE_TYPES = new Set(['image', 'material'])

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
  return project.nodes.find((node) => node.type === 'material-output')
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
  const outputNodes = project.nodes.filter((node) => node.type === 'material-output')
  if (outputNodes.length === 0) return []
  const outputIds = new Set(outputNodes.map((node) => node.id))
  const connectedPorts = new Set(
    project.connections
      .filter((connection) => outputIds.has(connection.to.nodeId))
      .map((connection) => connection.to.portId),
  )
  return PBR_MAPS.filter((map) => connectedPorts.has(map)).map((map) => ({
    map,
    label: PBR_MAP_LABELS[map],
  }))
}

function findNode(project: MaterialProject, nodeId: string): GraphNode | undefined {
  return project.nodes.find((node) => node.id === nodeId)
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
    return { ok: false, error: 'Graph has no Material Output node.' }
  }
  const incoming = getMaterialOutputConnection(project, map, outputNode)
  if (!incoming) {
    if (map === 'baseColor') {
      return {
        ok: false,
        error: `Material Output node "${outputNode.id}" has no connected Base Color / Diffuse input.`,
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
    if (!SOURCE_NODE_TYPES.has(node.type) && !PREVIEW_NODE_TYPES.has(node.type)) {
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
