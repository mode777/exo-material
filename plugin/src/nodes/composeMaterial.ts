import type { NodeRegistration } from '../framework/nodeContract'
import { registerNode } from '../framework/nodeRegistry'

const registration: NodeRegistration = {
  definition: {
    type: 'compose-material',
    label: 'Compose Material',
    category: 'material',
    description: 'Bundles PBR map inputs into one material channel.',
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
        label: 'Material',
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
  },
}

registerNode(registration)
