import { describe, expect, it } from 'vitest'
import { defaultParams } from '../graph/catalog'
import type { NodeDefinition } from '../graph/types'
import {
  getNodeDefinition,
  getNodeRegistration,
  listNodeDefinitions,
  registerNode,
} from '../framework/nodeRegistry'
import './index'

const GRAY_OUT = [{ id: 'out', label: 'Output', kind: 'gray' as const }]

const EXPECTED_DEFINITIONS: NodeDefinition[] = [
  {
    type: 'noise',
    label: 'Noise',
    category: 'generator',
    description: 'Procedural noise pattern.',
    inputs: [],
    outputs: GRAY_OUT,
    params: [
      { key: 'scale', label: 'Scale', type: 'number', defaultValue: 8, min: 1, step: 1 },
      { key: 'octaves', label: 'Octaves', type: 'number', defaultValue: 4, min: 1, max: 8, step: 1 },
      { key: 'seed', label: 'Seed', type: 'number', defaultValue: 0, min: 0, step: 1 },
    ],
  },
  {
    type: 'voronoi',
    label: 'Voronoi',
    category: 'generator',
    description: 'Procedural Voronoi cell pattern.',
    inputs: [],
    outputs: GRAY_OUT,
    params: [
      { key: 'scale', label: 'Scale', type: 'number', defaultValue: 8, min: 1, step: 1 },
      { key: 'seed', label: 'Seed', type: 'number', defaultValue: 0, min: 0, step: 1 },
    ],
  },
  {
    type: 'gradient',
    label: 'Gradient',
    category: 'generator',
    description: 'Linear grayscale gradient.',
    inputs: [],
    outputs: GRAY_OUT,
    params: [
      { key: 'angle', label: 'Angle', type: 'number', defaultValue: 0, min: 0, max: 360, step: 1 },
      { key: 'scale', label: 'Scale', type: 'number', defaultValue: 1, min: 0.01, step: 0.1 },
    ],
  },
  {
    type: 'checker',
    label: 'Checker Pattern',
    category: 'generator',
    description: 'Repeating checker pattern.',
    inputs: [],
    outputs: GRAY_OUT,
    params: [{ key: 'scale', label: 'Scale', type: 'number', defaultValue: 8, min: 1, step: 1 }],
  },
  {
    type: 'image',
    label: 'Image Input',
    category: 'input',
    description: 'Image file from the workspace.',
    inputs: [],
    outputs: [{ id: 'out', label: 'Image', kind: 'color' }],
    params: [{ key: 'path', label: 'Image path', type: 'string', defaultValue: '' }],
  },
  {
    type: 'material',
    label: 'Material Input',
    category: 'input',
    description: 'Material folder with metadata and map images.',
    inputs: [],
    outputs: [
      { id: 'diffuse', label: 'Diffuse', kind: 'color' },
      { id: 'normal', label: 'Normal', kind: 'normal' },
      { id: 'roughness', label: 'Roughness', kind: 'gray' },
      { id: 'metalness', label: 'Metalness', kind: 'gray' },
      { id: 'ao', label: 'AO', kind: 'gray' },
      { id: 'height', label: 'Height', kind: 'gray' },
      { id: 'material', label: 'Material', kind: 'material' },
    ],
    params: [
      {
        key: 'folder',
        label: 'Material folder',
        type: 'string',
        defaultValue: '',
        action: { id: 'folder', label: 'Pick material…' },
      },
    ],
  },
  {
    type: 'blur',
    label: 'Blur',
    category: 'filter',
    description: 'Blurs a color image.',
    inputs: [{ id: 'in', label: 'Input', kind: 'color' }],
    outputs: [{ id: 'out', label: 'Output', kind: 'color' }],
    params: [{ key: 'radius', label: 'Radius', type: 'number', defaultValue: 4, min: 0, step: 1 }],
  },
  {
    type: 'mix',
    label: 'Mix',
    category: 'blend',
    description: 'Blends two inputs with Blender-style mix modes, scalar mixing, or normal blending.',
    inputs: [
      { id: 'a', label: 'A', kind: 'any', kindFromParam: 'dataType' },
      { id: 'b', label: 'B', kind: 'any', kindFromParam: 'dataType' },
      { id: 'factor', label: 'Factor', kind: 'gray', optional: true },
    ],
    outputs: [{ id: 'out', label: 'Output', kind: 'any', kindFromParam: 'dataType' }],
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
        key: 'blendType',
        label: 'Blend Type',
        type: 'select',
        defaultValue: 'mix',
        options: [
          { value: 'mix', label: 'Mix' },
          { value: 'darken', label: 'Darken' },
          { value: 'multiply', label: 'Multiply' },
          { value: 'burn', label: 'Burn' },
          { value: 'lighten', label: 'Lighten' },
          { value: 'screen', label: 'Screen' },
          { value: 'overlay', label: 'Overlay' },
          { value: 'soft-light', label: 'Soft Light' },
          { value: 'hard-light', label: 'Hard Light' },
          { value: 'difference', label: 'Difference' },
          { value: 'exclusion', label: 'Exclusion' },
          { value: 'hue', label: 'Hue' },
          { value: 'saturation', label: 'Saturation' },
          { value: 'color', label: 'Color' },
          { value: 'value', label: 'Value' },
          { value: 'divide', label: 'Divide' },
          { value: 'add', label: 'Add' },
          { value: 'subtract', label: 'Subtract' },
          { value: 'linear-light', label: 'Linear Light' },
          { value: 'dodge', label: 'Dodge' },
        ],
      },
      {
        key: 'clampFactor',
        label: 'Clamp Factor',
        type: 'select',
        defaultValue: 'on',
        options: [
          { value: 'on', label: 'On' },
          { value: 'off', label: 'Off' },
        ],
      },
      {
        key: 'clampResult',
        label: 'Clamp Result',
        type: 'select',
        defaultValue: 'off',
        options: [
          { value: 'on', label: 'On' },
          { value: 'off', label: 'Off' },
        ],
      },
    ],
  },
  {
    type: 'color-ramp',
    label: 'Color Ramp',
    category: 'ramp',
    description: 'Maps a grayscale value through a color ramp.',
    inputs: [{ id: 'in', label: 'Input', kind: 'gray' }],
    outputs: [{ id: 'out', label: 'Color', kind: 'color' }],
    params: [
      { key: 'low', label: 'Low color', type: 'color', defaultValue: '#000000' },
      { key: 'high', label: 'High color', type: 'color', defaultValue: '#ffffff' },
      { key: 'midpoint', label: 'Midpoint', type: 'number', defaultValue: 0.5, min: 0, max: 1, step: 0.01 },
    ],
  },
  {
    type: 'math',
    label: 'Math',
    category: 'math',
    description: 'Combines two grayscale inputs with a math operation.',
    inputs: [
      { id: 'a', label: 'A', kind: 'gray' },
      { id: 'b', label: 'B', kind: 'gray', optional: true },
    ],
    outputs: GRAY_OUT,
    params: [
      {
        key: 'operation',
        label: 'Operation',
        type: 'select',
        defaultValue: 'multiply',
        options: [
          { value: 'add', label: 'Add' },
          { value: 'subtract', label: 'Subtract' },
          { value: 'multiply', label: 'Multiply' },
          { value: 'min', label: 'Minimum' },
          { value: 'max', label: 'Maximum' },
        ],
      },
    ],
  },
  {
    type: 'channel-split',
    label: 'Channel Split',
    category: 'channel',
    description: 'Splits a color image into RGBA grayscale maps.',
    inputs: [{ id: 'in', label: 'Color', kind: 'color' }],
    outputs: [
      { id: 'r', label: 'R', kind: 'gray' },
      { id: 'g', label: 'G', kind: 'gray' },
      { id: 'b', label: 'B', kind: 'gray' },
      { id: 'a', label: 'A', kind: 'gray' },
    ],
    params: [],
  },
  {
    type: 'channel-merge',
    label: 'Channel Merge',
    category: 'channel',
    description: 'Merges RGB(A) grayscale maps into a color image.',
    inputs: [
      { id: 'r', label: 'R', kind: 'gray' },
      { id: 'g', label: 'G', kind: 'gray' },
      { id: 'b', label: 'B', kind: 'gray' },
      { id: 'a', label: 'A', kind: 'gray', optional: true },
    ],
    outputs: [{ id: 'out', label: 'Color', kind: 'color' }],
    params: [],
  },
  {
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
  {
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
  {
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
]

describe('built-in node bundle', () => {
  it('self-registers every built-in definition in catalog order on bundle load', () => {
    const definitions = listNodeDefinitions()
    expect(definitions).toEqual(EXPECTED_DEFINITIONS)
    for (const definition of definitions) {
      expect(Object.keys(defaultParams(definition))).toEqual(
        definition.params.map((param) => param.key),
      )
    }
    expect(defaultParams(getNodeDefinition('mix')!)).toEqual({
      dataType: 'color',
      blendType: 'mix',
      clampFactor: 'on',
      clampResult: 'off',
    })
    expect(getNodeDefinition('blend-normal')).toBeUndefined()
  })

  it('registers shader hooks for procedural nodes and source hooks for input nodes', () => {
    for (const type of [
      'noise',
      'voronoi',
      'gradient',
      'checker',
      'blur',
      'mix',
      'color-ramp',
      'math',
      'channel-split',
      'channel-merge',
    ]) {
      expect(getNodeRegistration(type)?.shader).toBeTypeOf('function')
      expect(getNodeRegistration(type)?.source).toBeUndefined()
    }
    expect(getNodeRegistration('image')?.source).toBeTypeOf('function')
    expect(getNodeRegistration('material')?.source).toBeTypeOf('function')
    expect(getNodeRegistration('material')?.materialSource).toBeTypeOf('function')
    expect(getNodeRegistration('material')?.paramActions?.folder).toBeTypeOf('function')
    expect(getNodeRegistration('compose-material')?.shader).toBeUndefined()
    expect(getNodeRegistration('compose-material')?.source).toBeUndefined()
    expect(getNodeRegistration('decompose-material')?.shader).toBeUndefined()
    expect(getNodeRegistration('decompose-material')?.source).toBeUndefined()
    expect(getNodeRegistration('material-output')?.shader).toBeUndefined()
    expect(getNodeRegistration('material-output')?.source).toBeUndefined()
  })

  it('rejects duplicate registration through the loaded bundle registry', () => {
    const original = getNodeRegistration('noise')
    expect(original).toBeDefined()
    expect(() =>
      registerNode({
        definition: {
          ...original!.definition,
          label: 'Duplicate Noise',
        },
      }),
    ).toThrow(/Node type "noise" is already registered/)
    expect(getNodeDefinition('noise')).toEqual(original?.definition)
  })
})
