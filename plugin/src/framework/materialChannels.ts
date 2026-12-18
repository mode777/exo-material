import { resolvePortKind } from './nodeUtils'
import { getNodeDefinition, getNodeRegistration } from './nodeRegistry'
import { MATERIAL_PORT_KIND } from '../graph/types'
import type {
  GraphConnection,
  GraphNode,
  MaterialChannelBindings,
  MaterialProject,
  NodeDefinition,
  PbrChannel,
  PortDefinition,
  PortRef,
} from '../graph/types'

export type MaterialProducerResolution =
  | { status: 'texture'; ref: PortRef }
  | {
      status: 'bundle'
      nodeId: string
      nodeType: string
      portId: string
      channel: PbrChannel
    }
  | { status: 'missing'; channel: PbrChannel; message: string }

export type MaterialUnbundleBinding = {
  inputPort: PortDefinition
  channel: PbrChannel
}

export type MaterialUnbundleResolution = {
  channel: PbrChannel
  resolution: MaterialProducerResolution
}

export type OutputSlotProduction =
  | { status: 'unconnected' }
  | { status: 'direct'; from: PortRef }
  | {
      status: 'material-connection'
      from: PortRef
      channel: PbrChannel
      resolution: MaterialProducerResolution
    }

const TEXTURE_PORT_KINDS: ReadonlySet<PortDefinition['kind']> = new Set([
  'color',
  'gray',
  'normal',
])

export function findNode(project: MaterialProject, nodeId: string): GraphNode | undefined {
  return project.nodes.find((node) => node.id === nodeId)
}

export function findInputConnection(
  project: MaterialProject,
  nodeId: string,
  portId: string,
): GraphConnection | undefined {
  return project.connections.find(
    (connection) => connection.to.nodeId === nodeId && connection.to.portId === portId,
  )
}

function missing(channel: PbrChannel, message: string): MaterialProducerResolution {
  return { status: 'missing', channel, message }
}

function resolveChannelProducer(
  project: MaterialProject,
  from: PortRef,
  channel: PbrChannel,
  visiting: Set<string>,
): MaterialProducerResolution {
  const node = findNode(project, from.nodeId)
  if (!node) return missing(channel, `Source node "${from.nodeId}" does not exist.`)
  const definition = getNodeDefinition(node.type)
  if (!definition) {
    return missing(channel, `Source node type "${node.type}" is not supported.`)
  }
  const port = definition.outputs.find((candidate) => candidate.id === from.portId)
  if (!port) {
    return missing(
      channel,
      `Node "${node.id}" (${definition.label}) has no output port "${from.portId}".`,
    )
  }
  const portKind = resolvePortKind(port, node.params, definition)
  if (TEXTURE_PORT_KINDS.has(portKind)) {
    return { status: 'texture', ref: from }
  }
  if (portKind !== MATERIAL_PORT_KIND) {
    return missing(
      channel,
      `Output port "${port.label}" on node "${node.id}" has no concrete material channel.`,
    )
  }
  return resolveMaterialOutputChannel(project, node, definition, port, channel, visiting)
}

function resolveMaterialOutputChannel(
  project: MaterialProject,
  node: GraphNode,
  definition: NodeDefinition,
  port: PortDefinition,
  channel: PbrChannel,
  visiting: Set<string>,
): MaterialProducerResolution {
  const visitKey = `${node.id}:${port.id}:${channel}`
  if (visiting.has(visitKey)) {
    return missing(
      channel,
      `Material channel "${channel}" resolution contains a cycle at node "${node.id}" (${definition.label}).`,
    )
  }
  visiting.add(visitKey)
  try {
    const bindingPortId = port.materialChannels?.[channel]
    if (bindingPortId) {
      const inputPort = definition.inputs.find((candidate) => candidate.id === bindingPortId)
      if (inputPort) {
        const connection = findInputConnection(project, node.id, inputPort.id)
        if (!connection) {
          return missing(
            channel,
            `${definition.label} node "${node.id}" has no connected ${inputPort.label} input for material channel "${channel}".`,
          )
        }
        return resolveChannelProducer(project, connection.from, channel, visiting)
      }
      const outputPort = definition.outputs.find((candidate) => candidate.id === bindingPortId)
      if (outputPort) {
        return resolveChannelProducer(
          project,
          { nodeId: node.id, portId: outputPort.id },
          channel,
          visiting,
        )
      }
      return missing(
        channel,
        `${definition.label} node "${node.id}" binds material channel "${channel}" to unknown port "${bindingPortId}".`,
      )
    }

    const registration = getNodeRegistration(node.type)
    if (registration?.materialSource) {
      return {
        status: 'bundle',
        nodeId: node.id,
        nodeType: node.type,
        portId: port.id,
        channel,
      }
    }
    return missing(
      channel,
      `Material node "${node.id}" (${definition.label}) does not provide a "${channel}" channel.`,
    )
  } finally {
    visiting.delete(visitKey)
  }
}

export function resolveMaterialSourceChannel(
  project: MaterialProject,
  from: PortRef,
  channel: PbrChannel,
): MaterialProducerResolution {
  return resolveChannelProducer(project, from, channel, new Set())
}

export function findMaterialUnbundleBinding(
  definition: NodeDefinition,
  outputPortId: string,
): MaterialUnbundleBinding | undefined {
  for (const inputPort of definition.inputs) {
    if (inputPort.kind !== MATERIAL_PORT_KIND || !inputPort.materialChannels) continue
    for (const [channel, portId] of Object.entries(inputPort.materialChannels) as Array<
      [PbrChannel, string]
    >) {
      if (portId === outputPortId) return { inputPort, channel }
    }
  }
  return undefined
}

export function resolveMaterialUnbundleOutput(
  project: MaterialProject,
  nodeId: string,
  outputPortId: string,
): MaterialUnbundleResolution | undefined {
  const node = findNode(project, nodeId)
  if (!node) return undefined
  const definition = getNodeDefinition(node.type)
  if (!definition) return undefined
  const binding = findMaterialUnbundleBinding(definition, outputPortId)
  if (!binding) return undefined
  const connection = findInputConnection(project, node.id, binding.inputPort.id)
  if (!connection) {
    return {
      channel: binding.channel,
      resolution: missing(
        binding.channel,
        `Missing material channel "${binding.channel}" map for node "${node.id}" (${definition.label}): material input "${binding.inputPort.label}" is not connected.`,
      ),
    }
  }
  const resolution = resolveChannelProducer(project, connection.from, binding.channel, new Set())
  if (resolution.status === 'missing') {
    return {
      channel: binding.channel,
      resolution: {
        ...resolution,
        message: `Missing material channel "${binding.channel}" map for node "${node.id}" (${definition.label}): ${resolution.message}`,
      },
    }
  }
  return { channel: binding.channel, resolution }
}

function findBindingChannel(
  bindings: MaterialChannelBindings | undefined,
  portId: string,
): PbrChannel | undefined {
  if (!bindings) return undefined
  for (const [channel, boundPortId] of Object.entries(bindings) as Array<[PbrChannel, string]>) {
    if (boundPortId === portId) return channel
  }
  return undefined
}

export function resolveOutputSlotProduction(
  project: MaterialProject,
  outputNode: GraphNode,
  slot: PortDefinition,
): OutputSlotProduction {
  const direct = findInputConnection(project, outputNode.id, slot.id)
  if (direct) return { status: 'direct', from: direct.from }

  const definition = getNodeDefinition(outputNode.type)
  if (!definition) return { status: 'unconnected' }
  for (const inputPort of definition.inputs) {
    if (resolvePortKind(inputPort, outputNode.params, definition) !== MATERIAL_PORT_KIND) continue
    const materialConnection = findInputConnection(project, outputNode.id, inputPort.id)
    if (!materialConnection) continue
    const channel = slot.pbrChannel ?? findBindingChannel(inputPort.materialChannels, slot.id)
    if (!channel) continue
    return {
      status: 'material-connection',
      from: materialConnection.from,
      channel,
      resolution: resolveMaterialSourceChannel(project, materialConnection.from, channel),
    }
  }
  return { status: 'unconnected' }
}
