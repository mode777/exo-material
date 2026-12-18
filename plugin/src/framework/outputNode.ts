import { getNodeDefinition } from './nodeRegistry'
import { getNodeRegistration, listNodeDefinitions, listNodeRegistrations } from './nodeRegistry'
import { MATERIAL_PORT_KIND } from '../graph/types'
import type {
  GraphNode,
  MaterialProject,
  NodeDefinition,
  PbrChannel,
  PortDefinition,
  RgbaColor,
} from '../graph/types'

const FALLBACK_RGBA: RgbaColor = [255, 255, 255, 255]

export function getRegisteredOutputDefinitions(): NodeDefinition[] {
  return listNodeDefinitions().filter((definition) => definition.outputNode)
}

export function getOutputNodeDefinition(): NodeDefinition | undefined {
  return getRegisteredOutputDefinitions()[0]
}

export function getDefaultOutputDefinition(): NodeDefinition | undefined {
  return listNodeDefinitions().find((definition) => definition.outputNode?.defaultOnBlank)
}

export function findOutputNode(project: MaterialProject): GraphNode | undefined {
  return project.nodes.find((node) => getNodeDefinition(node.type)?.outputNode)
}

export function getOutputNodeDefinitionForProject(
  project: MaterialProject,
): NodeDefinition | undefined {
  const node = findOutputNode(project)
  return node ? getNodeDefinition(node.type) : undefined
}

export function getOutputSlots(definition: NodeDefinition | undefined): PortDefinition[] {
  return (definition?.inputs ?? []).filter((port) => port.kind !== MATERIAL_PORT_KIND)
}

export function getOutputSlotsForProject(project: MaterialProject): PortDefinition[] {
  const definition = getOutputNodeDefinitionForProject(project) ?? getOutputNodeDefinition()
  return getOutputSlots(definition)
}

export function getRegisteredOutputSlots(): PortDefinition[] {
  return getRegisteredOutputDefinitions().flatMap((definition) => getOutputSlots(definition))
}

export function findOutputSlot(slotId: string): PortDefinition | undefined {
  return getRegisteredOutputSlots().find((port) => port.id === slotId)
}

export function getOutputSlotLabel(slotId: string): string | undefined {
  return findOutputSlot(slotId)?.label
}

export function getOutputSlotDefaultRgba(slotId: string): RgbaColor {
  return findOutputSlot(slotId)?.defaultRgba ?? FALLBACK_RGBA
}

export function getOutputSlotExportSuffix(slotId: string): string | undefined {
  return findOutputSlot(slotId)?.exportSuffix
}

export function findOutputSlotByChannel(channel: PbrChannel): PortDefinition | undefined {
  return getRegisteredOutputSlots().find((port) => port.pbrChannel === channel)
}

export function getDefaultRgbaForChannel(channel: PbrChannel): RgbaColor {
  return findOutputSlotByChannel(channel)?.defaultRgba ?? FALLBACK_RGBA
}

export function getOutputNodeLabel(): string | undefined {
  return getOutputNodeDefinition()?.label
}

export function findNodeRegistration(type: string) {
  return getNodeRegistration(type)
}

export function hasOutputCapability(type: string): boolean {
  return Boolean(getNodeRegistration(type)?.definition.outputNode)
}

export function listOutputCapableRegistrations() {
  return listNodeRegistrations().filter((registration) => registration.definition.outputNode)
}
