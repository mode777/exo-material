import type { NodeRegistration } from '../framework/nodeContract'
import { registerNode } from '../framework/nodeRegistry'

const registration: NodeRegistration = {
  definition: {
    type: 'material-output',
    label: 'Material Output',
    category: 'output',
    description: 'Defines the PBR map outputs for preview and export.',
    inputs: [
      {
        id: 'baseColor',
        label: 'Base Color / Diffuse',
        kind: 'color',
        defaultRgba: [255, 255, 255, 255],
        exportSuffix: 'diff',
        pbrChannel: 'baseColor',
      },
      {
        id: 'normal',
        label: 'Normal (OpenGL)',
        kind: 'normal',
        optional: true,
        defaultRgba: [128, 128, 255, 255],
        exportSuffix: 'nor_gl',
        pbrChannel: 'normal',
      },
      {
        id: 'roughness',
        label: 'Roughness',
        kind: 'gray',
        optional: true,
        defaultRgba: [128, 128, 128, 255],
        exportSuffix: 'rough',
        pbrChannel: 'roughness',
      },
      {
        id: 'metalness',
        label: 'Metalness',
        kind: 'gray',
        optional: true,
        defaultRgba: [0, 0, 0, 255],
        exportSuffix: 'metal',
        pbrChannel: 'metalness',
      },
      {
        id: 'ao',
        label: 'AO',
        kind: 'gray',
        optional: true,
        defaultRgba: [255, 255, 255, 255],
        exportSuffix: 'ao',
        pbrChannel: 'ao',
      },
      {
        id: 'height',
        label: 'Height / Displacement',
        kind: 'gray',
        optional: true,
        defaultRgba: [128, 128, 128, 255],
        exportSuffix: 'disp',
        pbrChannel: 'height',
      },
      {
        id: 'material',
        label: 'Material',
        kind: 'material',
        optional: true,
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
    outputs: [],
    params: [],
    outputNode: {
      singleton: true,
      defaultOnBlank: { x: 320, y: 60 },
      missingCode: 'missing-material-output',
      duplicateCode: 'duplicate-material-output',
    },
  },
}

registerNode(registration)
