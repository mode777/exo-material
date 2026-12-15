import { describe, expect, it } from 'vitest'
import {
  NODE_DEFINITIONS,
  PBR_MAPS,
  createEmptyProject,
  defaultParams,
  expectedOutputKind,
  findPort,
  getNodeDefinition,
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
      'map-output',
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

  it('defines typed ports for Material Input and map outputs', () => {
    const material = getNodeDefinition('material')
    expect(material).toBeDefined()
    expect(findPort(material!, 'output', 'diffuse')?.kind).toBe('color')
    expect(findPort(material!, 'output', 'normal')?.kind).toBe('normal')
    for (const portId of ['roughness', 'metalness', 'ao', 'height']) {
      expect(findPort(material!, 'output', portId)?.kind).toBe('gray')
    }

    const mapOutput = getNodeDefinition('map-output')
    expect(mapOutput).toBeDefined()
    expect(findPort(mapOutput!, 'input', 'in')?.kind).toBe('any')
    const mapParam = mapOutput!.params.find((param) => param.key === 'map')
    expect(mapParam?.type).toBe('select')
    if (mapParam?.type === 'select') {
      expect(mapParam.options.map((option) => option.value)).toEqual([...PBR_MAPS])
    }
    expect(expectedOutputKind('baseColor')).toBe('color')
    expect(expectedOutputKind('normal')).toBe('normal')
    expect(expectedOutputKind('height')).toBe('gray')
  })

  it('creates an empty project with default export settings', () => {
    expect(createEmptyProject()).toEqual({
      schemaVersion: 1,
      nodes: [],
      connections: [],
      exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
    })
  })
})
