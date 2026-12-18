import type { NodeRegistration } from '../framework/nodeContract'
import { registerNode } from '../framework/nodeRegistry'

const registration: NodeRegistration = {
  definition: {
    type: 'decompose-material',
    label: 'Decompose Material',
    category: 'material',
    description: 'Unbundles a material channel into individual PBR maps.',
    inputs: [
      {
        id: 'material',
        label: 'Material',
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
      { id: 'diffuse', label: 'Diffuse', kind: 'color' },
      { id: 'normal', label: 'Normal', kind: 'normal' },
      { id: 'roughness', label: 'Roughness', kind: 'gray' },
      { id: 'metalness', label: 'Metalness', kind: 'gray' },
      { id: 'ao', label: 'AO', kind: 'gray' },
      { id: 'height', label: 'Height', kind: 'gray' },
    ],
    params: [],
  },
}

registerNode(registration)
