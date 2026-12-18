import { describe, expect, it } from 'vitest'
import {
  getTextureOutputPorts,
  isPreviewableDefinition,
} from '../graph/catalog'
import { getNodeDefinition } from '../framework/nodeRegistry'

describe('material bundle nodes', () => {
  it('registers Compose Material with required Base Color, optional maps and one material output', () => {
    const definition = getNodeDefinition('compose-material')
    expect(definition).toMatchObject({
      type: 'compose-material',
      label: 'Compose Material',
      category: 'material',
      inputs: [
        { id: 'baseColor', label: 'Base Color / Diffuse', kind: 'color' },
        { id: 'normal', label: 'Normal (OpenGL)', kind: 'normal', optional: true },
        { id: 'roughness', label: 'Roughness', kind: 'gray', optional: true },
        { id: 'metalness', label: 'Metalness', kind: 'gray', optional: true },
        { id: 'ao', label: 'AO', kind: 'gray', optional: true },
        { id: 'height', label: 'Height / Displacement', kind: 'gray', optional: true },
      ],
      outputs: [
        {
          id: 'material',
          kind: 'material',
          materialChannels: {
            baseColor: 'baseColor',
            normal: 'normal',
            roughness: 'roughness',
            metalness: 'metalness',
            ao: 'ao',
            height: 'height',
          },
        },
      ],
      params: [],
    })
    expect(getTextureOutputPorts(definition!)).toEqual([])
    expect(isPreviewableDefinition(definition!)).toBe(false)
  })

  it('registers Decompose Material with one required material input and six ordered map outputs', () => {
    const definition = getNodeDefinition('decompose-material')
    expect(definition).toMatchObject({
      type: 'decompose-material',
      label: 'Decompose Material',
      category: 'material',
      inputs: [
        {
          id: 'material',
          kind: 'material',
          materialChannels: {
            baseColor: 'diffuse',
            normal: 'normal',
            roughness: 'roughness',
            metalness: 'metalness',
            ao: 'ao',
            height: 'height',
          },
        },
      ],
      outputs: [
        { id: 'diffuse', kind: 'color' },
        { id: 'normal', kind: 'normal' },
        { id: 'roughness', kind: 'gray' },
        { id: 'metalness', kind: 'gray' },
        { id: 'ao', kind: 'gray' },
        { id: 'height', kind: 'gray' },
      ],
      params: [],
    })
    expect(definition!.inputs[0].optional).toBeFalsy()
    expect(getTextureOutputPorts(definition!).map((port) => port.id)).toEqual([
      'diffuse',
      'normal',
      'roughness',
      'metalness',
      'ao',
      'height',
    ])
    expect(isPreviewableDefinition(definition!)).toBe(true)
  })

  it('self-registers material nodes in catalog order under the Material category', () => {
    const materialTypes = [getNodeDefinition('compose-material'), getNodeDefinition('decompose-material')]
      .filter((definition) => definition?.category === 'material')
      .map((definition) => definition?.type)
    expect(materialTypes).toEqual(['compose-material', 'decompose-material'])
  })
})
