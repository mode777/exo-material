import type { GraphNode, MaterialProject } from '../graph/types'
import { NODE_PREVIEW_SIZE } from './nodePreviewPlan'

function paramEntries(params: GraphNode['params']): Array<[string, string | number]> {
  return Object.keys(params)
    .sort()
    .map((key) => [key, params[key]])
}

export function nodePreviewKey(
  project: MaterialProject,
  nodeId: string,
  resolution = NODE_PREVIEW_SIZE,
): string | null {
  const target = project.nodes.find((node) => node.id === nodeId)
  if (!target) return null
  const visiting = new Set<string>()

  const serializeNode = (node: GraphNode): unknown => {
    if (visiting.has(node.id)) return { cycle: node.id }
    visiting.add(node.id)
    const incoming = project.connections
      .filter((connection) => connection.to.nodeId === node.id)
      .slice()
      .sort((a, b) => {
        const left = `${a.to.portId}\u0000${a.from.nodeId}\u0000${a.from.portId}`
        const right = `${b.to.portId}\u0000${b.from.nodeId}\u0000${b.from.portId}`
        return left < right ? -1 : left > right ? 1 : 0
      })
    const upstream = incoming.map((connection) => {
      const source = project.nodes.find(
        (node) => node.id === connection.from.nodeId,
      )
      return {
        toPortId: connection.to.portId,
        fromNodeId: connection.from.nodeId,
        fromPortId: connection.from.portId,
        source: source ? serializeNode(source) : null,
      }
    })
    visiting.delete(node.id)
    return {
      id: node.id,
      type: node.type,
      params: paramEntries(node.params),
      upstream,
    }
  }

  return JSON.stringify({
    resolution,
    node: serializeNode(target),
  })
}
