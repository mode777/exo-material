import { describe, expect, it } from 'vitest'
import type { NodeDefinition, PortDefinition } from '../graph/types'
import { resolvePortKind } from './nodeUtils'

const definition: NodeDefinition = {
  type: 'dynamic-kind',
  label: 'Dynamic Kind',
  category: 'blend',
  description: 'Test node with parameter-driven port kinds.',
  inputs: [],
  outputs: [],
  params: [
    {
      key: 'dataType',
      label: 'Data Type',
      type: 'select',
      defaultValue: 'color',
      options: [
        { value: 'color', label: 'Color' },
        { value: 'gray', label: 'Float' },
        { value: 'normal', label: 'Normal' },
      ],
    },
    {
      key: 'toggle',
      label: 'Toggle',
      type: 'select',
      defaultValue: 'off',
      options: [
        { value: 'on', label: 'On' },
        { value: 'off', label: 'Off' },
      ],
    },
  ],
}

const dynamicPort: PortDefinition = {
  id: 'out',
  label: 'Output',
  kind: 'any',
  kindFromParam: 'dataType',
}

describe('resolvePortKind', () => {
  it('returns static port kinds unchanged', () => {
    for (const kind of ['color', 'gray', 'normal', 'material'] as const) {
      expect(resolvePortKind({ id: 'p', label: 'P', kind }, { dataType: 'normal' }, definition)).toBe(
        kind,
      )
    }
  })

  it('resolves parameter-driven kinds from node values and select defaults', () => {
    expect(resolvePortKind(dynamicPort, { dataType: 'color' }, definition)).toBe('color')
    expect(resolvePortKind(dynamicPort, { dataType: 'gray' }, definition)).toBe('gray')
    expect(resolvePortKind(dynamicPort, { dataType: 'normal' }, definition)).toBe('normal')
    expect(resolvePortKind(dynamicPort, {}, definition)).toBe('color')
  })

  it('falls back to any for invalid, missing or unknown parameter metadata', () => {
    expect(resolvePortKind(dynamicPort, { dataType: 'bogus' }, definition)).toBe('color')
    expect(resolvePortKind(dynamicPort, { dataType: 'material' }, definition)).toBe('color')
    expect(resolvePortKind({ ...dynamicPort, kindFromParam: 'missing' }, {}, definition)).toBe('any')
    expect(resolvePortKind({ ...dynamicPort, kindFromParam: 'toggle' }, { toggle: 'on' }, definition)).toBe(
      'any',
    )
    expect(resolvePortKind({ ...dynamicPort, kindFromParam: undefined }, {}, definition)).toBe('any')
    expect(resolvePortKind({ ...dynamicPort, kind: 'any' }, { dataType: 'normal' })).toBe('normal')
  })
})
