import { describe, expect, it } from 'vitest'
import {
  addConnection,
  addNode,
  moveNode,
  parseProjectText,
  removeConnection,
  removeNode,
  serializeProject,
  updateExportSettings,
  updateNodeParams,
} from './project'
import { createEmptyProject, defaultParams, getNodeDefinition } from './catalog'
import type { MaterialProject } from './types'

function validProject(): MaterialProject {
  return {
    schemaVersion: 1,
    nodes: [
      {
        id: 'mat',
        type: 'material',
        x: 10,
        y: 20,
        params: { ...defaultParams(getNodeDefinition('material')!), folder: '/rocks' },
      },
      {
        id: 'out',
        type: 'material-output',
        x: 300,
        y: 20,
        params: defaultParams(getNodeDefinition('material-output')!),
      },
    ],
    connections: [
      {
        id: 'c1',
        from: { nodeId: 'mat', portId: 'diffuse' },
        to: { nodeId: 'out', portId: 'baseColor' },
      },
    ],
    exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
  }
}

describe('project parse and serialize', () => {
  it('treats empty text as a new project with a default Material Output node', () => {
    const result = parseProjectText('   \n')
    expect(result).toEqual({ ok: true, project: createEmptyProject() })
    if (!result.ok) return
    expect(result.project.nodes).toHaveLength(1)
    expect(result.project.nodes[0].type).toBe('material-output')
  })

  it('leaves existing saved projects without a Material Output node unchanged', () => {
    const saved = {
      schemaVersion: 1,
      nodes: [{ id: 'n1', type: 'noise', x: 12, y: 34, params: { scale: 16 } }],
      connections: [],
      exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
    }
    const result = parseProjectText(JSON.stringify(saved))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.project.nodes).toHaveLength(1)
    expect(result.project.nodes[0].type).toBe('noise')
  })

  it('parses valid JSON and fills missing catalog defaults', () => {
    const result = parseProjectText(
      JSON.stringify({
        schemaVersion: 1,
        nodes: [{ id: 'n1', type: 'noise', x: 12, y: 34, params: { scale: 16 } }],
        connections: [],
        exportSettings: { resolution: '4k', format: 'png', jpgQuality: 0.75 },
      }),
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.project.nodes[0]).toEqual({
      id: 'n1',
      type: 'noise',
      x: 12,
      y: 34,
      params: { scale: 16, octaves: 4, seed: 0 },
    })
    expect(result.project.exportSettings).toEqual({
      resolution: '4k',
      format: 'png',
      jpgQuality: 0.75,
    })
  })

  it('round-trips a valid project through serialize and parse', () => {
    const source = validProject()
    const text = serializeProject(source)
    expect(text.endsWith('\n')).toBe(true)
    expect(parseProjectText(text)).toEqual({ ok: true, project: source })
  })

  it.each([
    ['{', 'not valid JSON'],
    ['[]', 'must be a JSON object'],
    [JSON.stringify({ schemaVersion: 2, nodes: [], connections: [], exportSettings: {} }), 'schemaVersion'],
    [
      JSON.stringify({ schemaVersion: 1, nodes: 'no', connections: [], exportSettings: {} }),
      '"nodes" must be an array',
    ],
    [
      JSON.stringify({ schemaVersion: 1, nodes: [{ id: '', type: 'noise', x: 0, y: 0 }], connections: [], exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 } }),
      'non-empty string id',
    ],
    [
      JSON.stringify({ schemaVersion: 1, nodes: [{ id: 'n', type: 'noise', x: 'bad', y: 0 }], connections: [], exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 } }),
      'finite numeric x',
    ],
    [
      JSON.stringify({ schemaVersion: 1, nodes: [], connections: [{ id: 'c', from: {}, to: {} }], exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 } }),
      'string nodeId and portId',
    ],
    [
      JSON.stringify({ schemaVersion: 1, nodes: [], connections: [], exportSettings: { resolution: '2k', format: 'webp', jpgQuality: 0.9 } }),
      'format must be',
    ],
    [
      JSON.stringify({ schemaVersion: 1, nodes: [], connections: [], exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 2 } }),
      'JPG quality',
    ],
  ])('rejects invalid project text %#', (text, expectedError) => {
    const result = parseProjectText(text)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toContain(expectedError)
  })
})

describe('project mutations', () => {
  it('adds unique nodes with defaults, positions and default spacing', () => {
    const base = removeNode(createEmptyProject(), 'node-1')
    const first = addNode(base, 'noise')
    expect(first.nodes[0]).toMatchObject({
      id: 'node-1',
      type: 'noise',
      x: 60,
      y: 60,
      params: { scale: 8, octaves: 4, seed: 0 },
    })
    const second = addNode(first, 'blur', { x: 400, y: 500 })
    expect(second.nodes[1]).toMatchObject({ id: 'node-2', type: 'blur', x: 400, y: 500 })
    expect(() => addNode(first, 'unknown')).toThrow(/Unknown node type/)
  })

  it('removes a node and its attached connections', () => {
    const next = removeNode(validProject(), 'out')
    expect(next.nodes.map((node) => node.id)).toEqual(['mat'])
    expect(next.connections).toEqual([])
  })

  it('moves nodes and updates node params immutably', () => {
    const source = validProject()
    const moved = moveNode(source, 'mat', 99, 88)
    expect(moved.nodes[0]).toMatchObject({ x: 99, y: 88 })
    expect(source.nodes[0]).toMatchObject({ x: 10, y: 20 })
    const updated = updateNodeParams(moved, 'mat', { folder: '/new-rocks' })
    expect(updated.nodes[0].params.folder).toBe('/new-rocks')
    expect(moved.nodes[0].params.folder).toBe('/rocks')
  })

  it('adds valid connections, rejects invalid ones and removes connections', () => {
    const graph = addNode(createEmptyProject(), 'material')
    const result = addConnection(
      graph,
      { nodeId: 'node-2', portId: 'diffuse' },
      { nodeId: 'node-1', portId: 'baseColor' },
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.connection.id).toBe('connection-1')
    expect(result.project.connections).toHaveLength(1)

    const rejected = addConnection(
      result.project,
      { nodeId: 'node-2', portId: 'diffuse' },
      { nodeId: 'node-1', portId: 'baseColor' },
    )
    expect(rejected).toEqual({ ok: false, error: 'Connection already exists.' })

    const removed = removeConnection(result.project, 'connection-1')
    expect(removed.connections).toEqual([])
  })

  it('rejects incompatible port kinds and cycles', () => {
    const base = removeNode(createEmptyProject(), 'node-1')
    const empty = addNode(addNode(addNode(base, 'blur'), 'blur'), 'noise')
    const wrongKind = addConnection(
      empty,
      { nodeId: 'node-3', portId: 'out' },
      { nodeId: 'node-1', portId: 'in' },
    )
    expect(wrongKind.ok).toBe(false)
    if (!wrongKind.ok) expect(wrongKind.error).toMatch(/Cannot connect/)

    const first = addConnection(
      empty,
      { nodeId: 'node-1', portId: 'out' },
      { nodeId: 'node-2', portId: 'in' },
    )
    expect(first.ok).toBe(true)
    if (!first.ok) return
    const cycle = addConnection(
      first.project,
      { nodeId: 'node-2', portId: 'out' },
      { nodeId: 'node-1', portId: 'in' },
    )
    expect(cycle).toEqual({ ok: false, error: 'Connection would create a cycle.' })
  })

  it('updates export settings and clamps JPG quality', () => {
    const source = createEmptyProject()
    expect(updateExportSettings(source, { resolution: '4k', format: 'png' }).exportSettings).toEqual({
      resolution: '4k',
      format: 'png',
      jpgQuality: 0.9,
    })
    expect(updateExportSettings(source, { jpgQuality: 2 }).exportSettings.jpgQuality).toBe(1)
    expect(updateExportSettings(source, { jpgQuality: -0.5 }).exportSettings.jpgQuality).toBe(0)
  })
})
