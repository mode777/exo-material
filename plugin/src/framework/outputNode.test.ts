import { afterEach, describe, expect, it, vi } from 'vitest'
import { getOutputSlotDefaultRgba, getOutputSlotsForProject } from './outputNode'
import {
  createNodeRegistry,
  getActiveNodeRegistry,
  replaceNodeRegistry,
  type NodeRegistry,
} from './nodeRegistry'
import { createEmptyProject, defaultParams, getNodeDefinition } from '../graph/catalog'
import type { GraphConnection, GraphNode, MaterialProject, ParamValues } from '../graph/types'
import { validateProject } from '../graph/validate'
import {
  exportMaterialProject,
  type MapPixelRenderResult,
} from '../export/exportMaterial'
import { buildMaterialMetadata } from '../export/metadata'
import { getMapExportFileName, getMapExportSuffix } from '../export/exportPaths'
import { createDefaultMapPixels } from '../webgpu/mapExporter'
import { buildSpherePlan } from '../webgpu/pbrPlan'
import { buildPreviewPlan, getPreviewMapOutputs } from '../webgpu/graphPlan'
import type { PreviewWorkspaceReader } from '../webgpu/workspaceSources'

let previous: NodeRegistry | null = null

function registerCustomNodes(active: NodeRegistry): void {
  active.registerNode({
    definition: {
      type: 'test-source',
      label: 'Test Source',
      category: 'input',
      description: 'Test workspace source.',
      inputs: [],
      outputs: [
        { id: 'out', label: 'Out', kind: 'color' },
        { id: 'gray', label: 'Gray', kind: 'gray' },
      ],
      params: [],
    },
    source: ({ portId }) => ({ path: `/workspace/${portId}.png` }),
  })
  active.registerNode({
    definition: {
      type: 'test-output',
      label: 'Test Output',
      category: 'output',
      description: 'Alternate output node using the public capability contract.',
      inputs: [
        {
          id: 'albedo',
          label: 'Albedo',
          kind: 'color',
          defaultRgba: [10, 20, 30, 255],
          exportSuffix: 'alb',
          pbrChannel: 'baseColor',
        },
        {
          id: 'gloss',
          label: 'Gloss',
          kind: 'gray',
          optional: true,
          defaultRgba: [40, 50, 60, 255],
          exportSuffix: 'gls',
          pbrChannel: 'roughness',
        },
      ],
      outputs: [],
      params: [{ key: 'tag', label: 'Tag', type: 'string', defaultValue: 'v1' }],
      outputNode: {
        singleton: true,
        defaultOnBlank: { x: 11, y: 22 },
        missingCode: 'missing-test-output',
        duplicateCode: 'duplicate-test-output',
      },
    },
  })
}

async function withCustomRegistry(
  run: () => void | Promise<void>,
): Promise<void> {
  previous = replaceNodeRegistry(createNodeRegistry())
  registerCustomNodes(getActiveNodeRegistry())
  try {
    await run()
  } finally {
    if (previous) replaceNodeRegistry(previous)
    previous = null
  }
}

function makeNode(id: string, type: string, params: Partial<ParamValues> = {}): GraphNode {
  const definition = getNodeDefinition(type)
  if (!definition) throw new Error(`Unknown test node type ${type}`)
  const merged = defaultParams(definition)
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) merged[key] = value
  }
  return { id, type, x: 0, y: 0, params: merged }
}

function connect(
  id: string,
  fromNode: string,
  fromPort: string,
  toNode: string,
  toPort: string,
): GraphConnection {
  return { id, from: { nodeId: fromNode, portId: fromPort }, to: { nodeId: toNode, portId: toPort } }
}

function customProject(): MaterialProject {
  return {
    schemaVersion: 1,
    nodes: [makeNode('source', 'test-source'), makeNode('out', 'test-output')],
    connections: [
      connect('c1', 'source', 'out', 'out', 'albedo'),
      connect('c2', 'source', 'gray', 'out', 'gloss'),
    ],
    exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
  }
}

const workspace: PreviewWorkspaceReader = {
  readText: vi.fn(async (path: string) => ({ path, version: 'v1', text: '{}' })),
  readBinary: vi.fn(async (path: string) => ({
    path,
    version: 'v1',
    bytes: new ArrayBuffer(0),
  })),
}

afterEach(() => {
  if (previous) {
    replaceNodeRegistry(previous)
    previous = null
  }
})

describe('generic output-node capabilities', () => {
  it('drives blank defaults, singleton cardinality and errors from the registered capability', async () => {
    await withCustomRegistry(() => {
      const project = createEmptyProject()
      expect(project.nodes).toEqual([
        {
          id: 'node-1',
          type: 'test-output',
          x: 11,
          y: 22,
          params: { tag: 'v1' },
        },
      ])

      const missing = validateProject({ ...project, nodes: [], connections: [] })
      expect(missing).toContainEqual(
        expect.objectContaining({
          severity: 'error',
          code: 'missing-test-output',
          message: 'Graph has no Test Output node.',
        }),
      )

      const duplicate = validateProject({
        ...customProject(),
        nodes: [
          makeNode('source', 'test-source'),
          makeNode('out1', 'test-output'),
          makeNode('out2', 'test-output'),
        ],
        connections: [connect('c1', 'source', 'out', 'out1', 'albedo')],
      })
      expect(duplicate).toContainEqual(
        expect.objectContaining({
          severity: 'error',
          code: 'duplicate-test-output',
          nodeId: 'out2',
          message:
            'Duplicate Test Output node "out2"; a graph may contain only one Test Output node.',
        }),
      )
      expect(validateProject(customProject())).toEqual([])
    })
  })

  it('drives slots, labels, default pixels, suffixes, sphere channels, preview and export from port metadata', async () => {
    await withCustomRegistry(async () => {
      const project = customProject()
      expect(getOutputSlotsForProject(project).map((slot) => slot.id)).toEqual([
        'albedo',
        'gloss',
      ])
      expect(getOutputSlotDefaultRgba('albedo')).toEqual([10, 20, 30, 255])
      expect(getPreviewMapOutputs(project)).toEqual([
        { map: 'albedo', label: 'Albedo' },
        { map: 'gloss', label: 'Gloss' },
      ])
      expect([...createDefaultMapPixels('albedo', 1)]).toEqual([10, 20, 30, 255])
      expect([...createDefaultMapPixels('gloss', 1)]).toEqual([40, 50, 60, 255])
      expect(getMapExportSuffix('albedo')).toBe('alb')
      expect(getMapExportSuffix('gloss')).toBe('gls')
      expect(getMapExportFileName('rock', 'albedo', '2k', 'jpg')).toBe(
        'rock_alb_2k.jpg',
      )

      const sphere = buildSpherePlan(project)
      expect(sphere.ok).toBe(true)
      if (sphere.ok) {
        expect(sphere.plan.maps).toEqual({
          baseColor: 'source:out',
          roughness: 'source:gray',
        })
      }

      const preview = buildPreviewPlan(project, 'albedo')
      expect(preview.ok).toBe(true)
      if (preview.ok) {
        expect(preview.plan.outputTextureKey).toBe('source:out')
        expect(preview.plan.steps.map((step) => step.nodeType)).toEqual(['test-source'])
      }

      const metadata = buildMaterialMetadata({
        projectPath: '/materials/rock.material.json',
        resolution: '2k',
        format: 'jpg',
        savedAt: '2026-12-15T00:00:00.000Z',
        maps: [
          {
            map: 'albedo',
            path: '/materials/rock/rock_alb_2k.jpg',
            bytes: new Uint8Array([1]),
          },
        ],
      })
      expect(metadata.selection.maps[0]).toMatchObject({
        key: 'albedo',
        label: 'Albedo',
      })

      const renderMapPixels = vi.fn(
        async (
          _project: MaterialProject,
          _map: string,
          size: number,
        ): Promise<MapPixelRenderResult> => ({
          ok: true,
          width: size,
          height: size,
          pixels: new Uint8ClampedArray(4),
        }),
      )
      const writer = {
        ensureDirectory: vi.fn(async () => undefined),
        writeFile: vi.fn(async (path: string) => ({ path, version: 'v1' })),
      }
      const result = await exportMaterialProject({
        project,
        projectPath: '/materials/rock.material.json',
        workspace,
        writer,
        renderer: { renderMapPixels },
        encodeImage: vi.fn(async () => new Uint8Array([1]).buffer as ArrayBuffer),
      })
      expect(result.ok).toBe(true)
      if (!result.ok) return
      expect(result.files.map((file) => [file.map, file.mapLabel, file.path])).toEqual([
        ['albedo', 'Albedo', '/materials/rock/rock_alb_2k.jpg'],
        ['gloss', 'Gloss', '/materials/rock/rock_gls_2k.jpg'],
      ])
      expect(renderMapPixels.mock.calls.map((call) => call[1])).toEqual([
        'albedo',
        'gloss',
      ])
    })
  })
})
