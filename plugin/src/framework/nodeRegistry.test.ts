import { describe, expect, it } from 'vitest'
import type { NodeRegistration } from './nodeContract'
import {
  createNodeRegistry,
  getActiveNodeRegistry,
  replaceNodeRegistry,
  resetNodeRegistry,
} from './nodeRegistry'

function registration(type: string, label = type): NodeRegistration {
  return {
    definition: {
      type,
      label,
      category: 'generator',
      description: `${label} description`,
      inputs: [],
      outputs: [{ id: 'out', label: 'Output', kind: 'gray' }],
      params: [],
    },
  }
}

describe('node registry', () => {
  it('registers, looks up and lists definitions in insertion order', () => {
    const registry = createNodeRegistry()
    registry.registerNode(registration('first', 'First'))
    registry.registerNode(registration('second', 'Second'))
    registry.registerNode(registration('third', 'Third'))

    expect(registry.getNodeDefinition('second')?.label).toBe('Second')
    expect(registry.getNodeRegistration('first')?.definition.type).toBe('first')
    expect(registry.getNodeDefinition('missing')).toBeUndefined()
    expect(registry.listNodeDefinitions().map((definition) => definition.type)).toEqual([
      'first',
      'second',
      'third',
    ])
    expect(registry.listNodeRegistrations()).toHaveLength(3)
  })

  it('rejects duplicate types with an actionable error and keeps the original', () => {
    const registry = createNodeRegistry()
    registry.registerNode(registration('noise', 'Original'))
    expect(() => registry.registerNode(registration('noise', 'Replacement'))).toThrow(
      /Node type "noise" is already registered/,
    )
    expect(registry.getNodeDefinition('noise')?.label).toBe('Original')
    expect(registry.listNodeDefinitions()).toHaveLength(1)
  })

  it('rejects registrations without a valid definition type', () => {
    const registry = createNodeRegistry()
    expect(() =>
      registry.registerNode({
        definition: {
          type: '   ',
          label: 'Broken',
          category: 'generator',
          description: '',
          inputs: [],
          outputs: [],
          params: [],
        },
      }),
    ).toThrow(/non-empty string type/)
  })

  it('resets an isolated registry and swaps the active registry for tests', () => {
    const registry = createNodeRegistry()
    registry.registerNode(registration('isolated'))
    expect(registry.listNodeDefinitions()).toHaveLength(1)
    registry.reset()
    expect(registry.listNodeDefinitions()).toEqual([])

    const previous = replaceNodeRegistry(createNodeRegistry())
    try {
      expect(getActiveNodeRegistry().listNodeDefinitions()).toEqual([])
      resetNodeRegistry()
      expect(getActiveNodeRegistry().listNodeDefinitions()).toEqual([])
    } finally {
      replaceNodeRegistry(previous)
    }
  })
})
