import { PROJECT_SCHEMA_VERSION } from './types'
import type {
  ExportSettings,
  GraphNode,
  MaterialProject,
  NodeDefinition,
  ParamValues,
  PortDefinition,
  PortKind,
} from './types'

export const PBR_MAPS = [
  'baseColor',
  'normal',
  'roughness',
  'metalness',
  'ao',
  'height',
] as const

export type PbrMap = (typeof PBR_MAPS)[number]

export const PBR_MAP_LABELS: Record<PbrMap, string> = {
  baseColor: 'Base Color / Diffuse',
  normal: 'Normal (OpenGL)',
  roughness: 'Roughness',
  metalness: 'Metalness',
  ao: 'AO',
  height: 'Height / Displacement',
}

export const MAP_OUTPUT_KINDS: Record<PbrMap, PortKind> = {
  baseColor: 'color',
  normal: 'normal',
  roughness: 'gray',
  metalness: 'gray',
  ao: 'gray',
  height: 'gray',
}

export type RgbaColor = readonly [number, number, number, number]

export const DEFAULT_MAP_RGBA: Record<PbrMap, RgbaColor> = {
  baseColor: [255, 255, 255, 255],
  normal: [128, 128, 255, 255],
  roughness: [128, 128, 128, 255],
  metalness: [0, 0, 0, 255],
  ao: [255, 255, 255, 255],
  height: [128, 128, 128, 255],
}

const DEFAULT_EXPORT_SETTINGS: ExportSettings = {
  resolution: '2k',
  format: 'jpg',
  jpgQuality: 0.9,
}

const OUTPUT_PORTS: PortDefinition[] = [
  { id: 'out', label: 'Output', kind: 'gray' },
]

const MATERIAL_OUTPUT_INPUTS: PortDefinition[] = PBR_MAPS.map((map) => ({
  id: map,
  label: PBR_MAP_LABELS[map],
  kind: MAP_OUTPUT_KINDS[map],
  ...(map === 'baseColor' ? {} : { optional: true }),
}))

export const NODE_DEFINITIONS: readonly NodeDefinition[] = [
  {
    type: 'noise',
    label: 'Noise',
    category: 'generator',
    description: 'Procedural noise pattern.',
    inputs: [],
    outputs: OUTPUT_PORTS,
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
    outputs: OUTPUT_PORTS,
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
    outputs: OUTPUT_PORTS,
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
    outputs: OUTPUT_PORTS,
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
    ],
    params: [{ key: 'folder', label: 'Material folder', type: 'string', defaultValue: '' }],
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
    description: 'Blends two color images.',
    inputs: [
      { id: 'a', label: 'A', kind: 'color' },
      { id: 'b', label: 'B', kind: 'color' },
      { id: 'factor', label: 'Factor', kind: 'gray' },
    ],
    outputs: [{ id: 'out', label: 'Output', kind: 'color' }],
    params: [{ key: 'opacity', label: 'Opacity', type: 'number', defaultValue: 0.5, min: 0, max: 1, step: 0.05 }],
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
    outputs: OUTPUT_PORTS,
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
    type: 'material-output',
    label: 'Material Output',
    category: 'output',
    description: 'Defines the PBR map outputs for preview and export.',
    inputs: MATERIAL_OUTPUT_INPUTS,
    outputs: [],
    params: [],
  },
]

const DEFINITIONS_BY_TYPE = new Map(NODE_DEFINITIONS.map((definition) => [definition.type, definition]))

export function getNodeDefinition(type: string): NodeDefinition | undefined {
  return DEFINITIONS_BY_TYPE.get(type)
}

export function defaultParams(definition: NodeDefinition): ParamValues {
  const params: ParamValues = {}
  for (const param of definition.params) params[param.key] = param.defaultValue
  return params
}

export function createDefaultExportSettings(): ExportSettings {
  return { ...DEFAULT_EXPORT_SETTINGS }
}

const DEFAULT_MATERIAL_OUTPUT_POSITION = { x: 320, y: 60 }

export function createEmptyProject(): MaterialProject {
  const definition = getNodeDefinition('material-output')
  const node: GraphNode = {
    id: 'node-1',
    type: 'material-output',
    x: DEFAULT_MATERIAL_OUTPUT_POSITION.x,
    y: DEFAULT_MATERIAL_OUTPUT_POSITION.y,
    params: definition ? defaultParams(definition) : {},
  }
  return {
    schemaVersion: PROJECT_SCHEMA_VERSION,
    nodes: [node],
    connections: [],
    exportSettings: createDefaultExportSettings(),
  }
}

export function isPbrMap(value: string): value is PbrMap {
  return (PBR_MAPS as readonly string[]).includes(value)
}

export function expectedOutputKind(map: PbrMap): PortKind {
  return MAP_OUTPUT_KINDS[map]
}

export function findPort(
  definition: NodeDefinition,
  direction: 'input' | 'output',
  portId: string,
): PortDefinition | undefined {
  return (direction === 'input' ? definition.inputs : definition.outputs).find(
    (port) => port.id === portId,
  )
}

const TEXTURE_OUTPUT_KINDS: ReadonlySet<PortDefinition['kind']> = new Set([
  'color',
  'gray',
  'normal',
])

export function getTextureOutputPorts(definition: NodeDefinition): PortDefinition[] {
  return definition.outputs.filter((port) => TEXTURE_OUTPUT_KINDS.has(port.kind))
}

export function isPreviewableDefinition(definition: NodeDefinition): boolean {
  return getTextureOutputPorts(definition).length > 0
}
