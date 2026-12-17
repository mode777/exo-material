import type { NodeDefinition } from '../graph/types'
import type { NodeRegistration } from './nodeContract'

export interface NodeRegistry {
  registerNode(registration: NodeRegistration): void
  getNodeRegistration(type: string): NodeRegistration | undefined
  getNodeDefinition(type: string): NodeDefinition | undefined
  listNodeDefinitions(): NodeDefinition[]
  listNodeRegistrations(): NodeRegistration[]
  reset(): void
}

function isRegistration(value: unknown): value is NodeRegistration {
  if (typeof value !== 'object' || value === null) return false
  const registration = value as Partial<NodeRegistration>
  if (typeof registration.definition !== 'object' || registration.definition === null) return false
  const type = registration.definition.type
  return typeof type === 'string' && type.trim().length > 0
}

export function createNodeRegistry(): NodeRegistry {
  const registrations = new Map<string, NodeRegistration>()

  return {
    registerNode(registration: NodeRegistration): void {
      if (!isRegistration(registration)) {
        throw new Error(
          'Cannot register node: registration must include a definition with a non-empty string type.',
        )
      }
      const type = registration.definition.type
      if (registrations.has(type)) {
        throw new Error(`Node type "${type}" is already registered.`)
      }
      registrations.set(type, registration)
    },
    getNodeRegistration(type: string): NodeRegistration | undefined {
      return registrations.get(type)
    },
    getNodeDefinition(type: string): NodeDefinition | undefined {
      return registrations.get(type)?.definition
    },
    listNodeDefinitions(): NodeDefinition[] {
      return [...registrations.values()].map((registration) => registration.definition)
    },
    listNodeRegistrations(): NodeRegistration[] {
      return [...registrations.values()]
    },
    reset(): void {
      registrations.clear()
    },
  }
}

let activeRegistry: NodeRegistry = createNodeRegistry()

export function getActiveNodeRegistry(): NodeRegistry {
  return activeRegistry
}

export function replaceNodeRegistry(registry: NodeRegistry): NodeRegistry {
  const previous = activeRegistry
  activeRegistry = registry
  return previous
}

export function resetNodeRegistry(): void {
  activeRegistry.reset()
}

export function registerNode(registration: NodeRegistration): void {
  activeRegistry.registerNode(registration)
}

export function getNodeRegistration(type: string): NodeRegistration | undefined {
  return activeRegistry.getNodeRegistration(type)
}

export function getNodeDefinition(type: string): NodeDefinition | undefined {
  return activeRegistry.getNodeDefinition(type)
}

export function listNodeDefinitions(): NodeDefinition[] {
  return activeRegistry.listNodeDefinitions()
}

export function listNodeRegistrations(): NodeRegistration[] {
  return activeRegistry.listNodeRegistrations()
}
