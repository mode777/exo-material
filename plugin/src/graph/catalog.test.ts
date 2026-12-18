import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MAP_RGBA,
  NODE_DEFINITIONS,
  PBR_MAPS,
  createEmptyProject,
  defaultParams,
  expectedOutputKind,
  findPort,
  getNodeDefinition,
  getTextureOutputPorts,
  isPreviewableDefinition,
} from './catalog'

describe('node catalog', () => {
  it('contains all required v1 node categories', () => {
    const types = NODE_DEFINITIONS.map((definition) => definition.type)
    for (const required of [
      'noise',
      'voronoi',
      'gradient',
      'checker',
      'image',
      'material',
      'blur',
      'mix',
      'color-ramp',
      'math',
      'channel-split',
      'channel-merge',
      'compose-material',
      'decompose-material',
      'material-output',
    ]) {
      expect(types).toContain(required)
    }
  })

  it('has unique node types, ports and valid default params', () => {
    const types = NODE_DEFINITIONS.map((definition) => definition.type)
    expect(new Set(types).size).toBe(types.length)

    for (const definition of NODE_DEFINITIONS) {
      const inputIds = definition.inputs.map((port) => port.id)
      const outputIds = definition.outputs.map((port) => port.id)
      expect(new Set(inputIds).size).toBe(inputIds.length)
      expect(new Set(outputIds).size).toBe(outputIds.length)
      expect(inputIds.filter((id) => outputIds.includes(id))).toEqual([])

      const params = defaultParams(definition)
      expect(Object.keys(params)).toEqual(definition.params.map((param) => param.key))
      for (const param of definition.params) {
        const value = params[param.key]
        if (param.type === 'number') {
          expect(typeof value).toBe('number')
          expect(Number.isFinite(value)).toBe(true)
          if (param.min !== undefined) expect(value as number).toBeGreaterThanOrEqual(param.min)
          if (param.max !== undefined) expect(value as number).toBeLessThanOrEqual(param.max)
        } else if (param.type === 'select') {
          expect(param.options.map((option) => option.value)).toContain(value)
        } else if (param.type === 'color') {
          expect(value).toMatch(/^#[0-9a-f]{6}$/i)
        } else {
          expect(typeof value).toBe('string')
        }
      }
    }
  })

  it('defines typed ports for Material Input and Material Output', () => {
    const material = getNodeDefinition('material')
    expect(material).toBeDefined()
    expect(findPort(material!, 'output', 'diffuse')?.kind).toBe('color')
    expect(findPort(material!, 'output', 'normal')?.kind).toBe('normal')
    for (const portId of ['roughness', 'metalness', 'ao', 'height']) {
      expect(findPort(material!, 'output', portId)?.kind).toBe('gray')
    }
    expect(findPort(material!, 'output', 'material')?.kind).toBe('material')

    const materialOutput = getNodeDefinition('material-output')
    expect(materialOutput).toBeDefined()
    expect(materialOutput).toMatchObject({
      type: 'material-output',
      label: 'Material Output',
      category: 'output',
      outputs: [],
      params: [],
    })
    expect(materialOutput!.inputs.map((port) => port.id)).toEqual([...PBR_MAPS, 'material'])
    expect(findPort(materialOutput!, 'input', 'material')).toMatchObject({
      kind: 'material',
      optional: true,
    })
    for (const map of PBR_MAPS) {
      const port = findPort(materialOutput!, 'input', map)
      expect(port?.kind).toBe(expectedOutputKind(map))
      expect(port?.label).toBeTruthy()
      if (map === 'baseColor') {
        expect(port?.optional).toBeFalsy()
      } else {
        expect(port?.optional).toBe(true)
      }
    }
    expect(expectedOutputKind('baseColor')).toBe('color')
    expect(expectedOutputKind('normal')).toBe('normal')
    expect(expectedOutputKind('height')).toBe('gray')
  })

  it('removes the legacy Map Output node from the catalog', () => {
    expect(getNodeDefinition('map-output')).toBeUndefined()
    expect(NODE_DEFINITIONS.map((definition) => definition.type)).not.toContain('map-output')
    const outputNodes = NODE_DEFINITIONS.filter((definition) => definition.category === 'output')
    expect(outputNodes.map((definition) => definition.type)).toEqual(['material-output'])
  })

  it('derives texture outputs and previewability from node definitions', () => {
    const material = getNodeDefinition('material')
    const channelSplit = getNodeDefinition('channel-split')
    const materialOutput = getNodeDefinition('material-output')
    if (!material || !channelSplit || !materialOutput) throw new Error('Missing definitions')

    expect(getTextureOutputPorts(material).map((port) => port.id)).toEqual([
      'diffuse',
      'normal',
      'roughness',
      'metalness',
      'ao',
      'height',
    ])
    expect(getTextureOutputPorts(channelSplit).map((port) => port.id)).toEqual([
      'r',
      'g',
      'b',
      'a',
    ])
    expect(isPreviewableDefinition(material)).toBe(true)
    expect(isPreviewableDefinition(channelSplit)).toBe(true)
    expect(getTextureOutputPorts(materialOutput)).toEqual([])
    expect(isPreviewableDefinition(materialOutput)).toBe(false)
    expect(getNodeDefinition('map-output')).toBeUndefined()

    const mix = getNodeDefinition('mix')
    if (!mix) throw new Error('Missing Mix definition')
    expect(defaultParams(mix)).toEqual({
      dataType: 'color',
      blendType: 'mix',
      clampFactor: 'on',
      clampResult: 'off',
    })
    expect(getTextureOutputPorts(mix).map((port) => port.id)).toEqual(['out'])
    expect(getTextureOutputPorts(mix, { dataType: 'gray' }).map((port) => port.id)).toEqual(['out'])
    expect(getTextureOutputPorts(mix, { dataType: 'normal' }).map((port) => port.id)).toEqual([
      'out',
    ])
    expect(isPreviewableDefinition(mix)).toBe(true)
  })

  it('omits blend-normal from the catalog', () => {
    expect(getNodeDefinition('blend-normal')).toBeUndefined()
    expect(NODE_DEFINITIONS.map((definition) => definition.type)).not.toContain('blend-normal')
  })

  it('provides shared default RGBA map constants', () => {
    expect(DEFAULT_MAP_RGBA.baseColor).toEqual([255, 255, 255, 255])
    expect(DEFAULT_MAP_RGBA.normal).toEqual([128, 128, 255, 255])
    expect(DEFAULT_MAP_RGBA.roughness).toEqual([128, 128, 128, 255])
    expect(DEFAULT_MAP_RGBA.metalness).toEqual([0, 0, 0, 255])
    expect(DEFAULT_MAP_RGBA.ao).toEqual([255, 255, 255, 255])
    expect(DEFAULT_MAP_RGBA.height).toEqual([128, 128, 128, 255])
  })

  it('creates a new project with default export settings and a Material Output node', () => {
    const project = createEmptyProject()
    expect(project).toMatchObject({
      schemaVersion: 1,
      connections: [],
      exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
    })
    expect(project.nodes).toHaveLength(1)
    expect(project.nodes[0]).toMatchObject({
      type: 'material-output',
      params: {},
    })
    expect(Number.isFinite(project.nodes[0].x)).toBe(true)
    expect(Number.isFinite(project.nodes[0].y)).toBe(true)
  })
})
