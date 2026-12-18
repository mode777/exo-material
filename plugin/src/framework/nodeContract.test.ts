import { describe, expect, it, vi } from 'vitest'
import type { NodeRegistration } from './nodeContract'

describe('node extension contract', () => {
  it('accepts generic output capabilities, slot metadata, actions and hooks', async () => {
    const action = vi.fn(async () => ({
      status: 'selected' as const,
      patch: { choice: 'picked' },
    }))
    const source = vi.fn(async () => ({ path: '/workspace/a.png' }))
    const shader = vi.fn(() => ({
      fragmentBody: '@fragment fn fs() -> @location(0) vec4<f32> { return vec4<f32>(1.0); }',
      uniforms: new Float32Array(16),
    }))

    const registration: NodeRegistration = {
      definition: {
        type: 'custom-node',
        label: 'Custom Node',
        category: 'input',
        description: 'Contract-only test node.',
        inputs: [],
        outputs: [{ id: 'out', label: 'Output', kind: 'color' }],
        params: [
          {
            key: 'choice',
            label: 'Choice',
            type: 'string',
            defaultValue: '',
            action: { id: 'choose', label: 'Choose…' },
          },
        ],
        outputNode: {
          singleton: true,
          defaultOnBlank: { x: 10, y: 20 },
          missingCode: 'missing-custom-output',
          duplicateCode: 'duplicate-custom-output',
        },
      },
      shader,
      source,
      paramActions: { choose: action },
    }

    const slot = {
      id: 'slot',
      label: 'Slot',
      kind: 'color' as const,
      defaultRgba: [1, 2, 3, 4] as const,
      exportSuffix: 'slot',
      pbrChannel: 'baseColor' as const,
    }
    expect(slot.defaultRgba).toEqual([1, 2, 3, 4])
    expect(slot.exportSuffix).toBe('slot')
    expect(slot.pbrChannel).toBe('baseColor')
    expect(registration.definition.outputNode?.singleton).toBe(true)
    expect(
      registration.definition.params[0].action,
    ).toEqual({ id: 'choose', label: 'Choose…' })

    const context = {
      node: { id: 'n', type: 'custom-node', x: 0, y: 0, params: { choice: '' } },
      param: registration.definition.params[0],
      services: { readText: async (path: string) => ({ path, version: 'v1', text: '' }) },
    }
    await expect(registration.paramActions?.choose(context)).resolves.toEqual({
      status: 'selected',
      patch: { choice: 'picked' },
    })
    await expect(
      registration.source?.({
        nodeId: 'n',
        portId: 'out',
        params: {},
        workspace: null,
      }),
    ).resolves.toEqual({ path: '/workspace/a.png' })
    expect(
      registration.shader?.({
        params: {},
        portId: 'out',
        resolution: 256,
        inputs: {},
      }).uniforms,
    ).toHaveLength(16)
  })
})
