import { describe, expect, it, vi } from 'vitest'
import { PBR_MAPS, defaultParams, getNodeDefinition } from '../graph/catalog'
import type { GraphConnection, GraphNode, MaterialProject, ParamValues } from '../graph/types'
import type { PreviewWorkspaceReader } from '../webgpu/workspaceSources'
import {
  exportMaterialProject,
  type MapPixelRenderResult,
  type MapPixelRenderer,
} from './exportMaterial'

function node(id: string, type: string, params: Partial<ParamValues> = {}): GraphNode {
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

function project(
  resolution: '1k' | '2k' | '4k' = '2k',
  format: 'png' | 'jpg' = 'jpg',
): MaterialProject {
  return {
    schemaVersion: 1,
    nodes: [
      node('out', 'material-output'),
      node('grad', 'gradient'),
      node('ramp', 'color-ramp'),
    ],
    connections: [
      connect('c1', 'grad', 'out', 'ramp', 'in'),
      connect('c2', 'ramp', 'out', 'out', 'baseColor'),
      connect('c3', 'grad', 'out', 'out', 'roughness'),
    ],
    exportSettings: { resolution, format, jpgQuality: 0.75 },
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

function setup() {
  const renderMapPixels = vi.fn(
    async (
      _p: MaterialProject,
      _map: string,
      size: number,
    ): Promise<MapPixelRenderResult> => ({
      ok: true,
      width: size,
      height: size,
      pixels: new Uint8ClampedArray(4),
    }),
  )
  const renderer: MapPixelRenderer = { renderMapPixels }
  const encodeImage = vi.fn(async (...args: unknown[]) => {
    void args
    return new Uint8Array([1, 2, 3]).buffer as ArrayBuffer
  })
  const writer = {
    ensureDirectory: vi.fn(async () => undefined),
    writeFile: vi.fn(async (...args: [string, ArrayBuffer | Uint8Array]) => {
      void args
      return { path: args[0], version: 'v1' }
    }),
  }
  return { renderer, renderMapPixels, encodeImage, writer }
}

describe('exportMaterialProject', () => {
  it('renders, encodes and writes all six PBR map slots in PBR order', async () => {
    const { renderer, renderMapPixels, encodeImage, writer } = setup()
    const result = await exportMaterialProject({
      project: project('2k', 'jpg'),
      projectPath: '/materials/rock.material.json',
      workspace,
      writer,
      renderer,
      encodeImage,
    })
    expect(result).toMatchObject({
      ok: true,
      folder: '/materials/rock',
      metadataPath: '/materials/rock/metadata.json',
    })
    if (!result.ok) return
    expect(result.files).toHaveLength(6)
    expect(result.files.map((file) => [file.map, file.path])).toEqual([
      ['baseColor', '/materials/rock/rock_diff_2k.jpg'],
      ['normal', '/materials/rock/rock_nor_gl_2k.jpg'],
      ['roughness', '/materials/rock/rock_rough_2k.jpg'],
      ['metalness', '/materials/rock/rock_metal_2k.jpg'],
      ['ao', '/materials/rock/rock_ao_2k.jpg'],
      ['height', '/materials/rock/rock_disp_2k.jpg'],
    ])
    for (const file of result.files) {
      expect(file).toMatchObject({ width: 2048, height: 2048, format: 'jpg', bytes: 3 })
    }
    expect(writer.ensureDirectory).toHaveBeenCalledWith('/materials/rock')
    expect(renderMapPixels.mock.calls.map((call) => [call[1], call[2]])).toEqual(
      PBR_MAPS.map((map) => [map, 2048]),
    )
    expect(encodeImage).toHaveBeenCalledTimes(6)
    expect(encodeImage.mock.calls[0].slice(1)).toEqual([2048, 2048, 'jpg', 0.75])
    expect(writer.writeFile).toHaveBeenCalledTimes(7)
    const metadataCall = writer.writeFile.mock.calls[6]
    expect(metadataCall[0]).toBe('/materials/rock/metadata.json')
    const metadata = JSON.parse(new TextDecoder().decode(metadataCall[1]))
    expect(metadata.schemaVersion).toBe(1)
    expect(metadata.selection.folder).toBe('/materials/rock')
    expect(metadata.selection.maps.map((entry: { key: string }) => entry.key)).toEqual([
      ...PBR_MAPS,
    ])
    expect(metadata.files.baseColor['2k'].jpg.size).toBe(3)
    expect(metadata.files.height['2k'].jpg.url).toBe('/materials/rock/rock_disp_2k.jpg')
    expect(metadata.selection.maps[0].md5).toMatch(/^[0-9a-f]{32}$/)
  })

  it('uses 4k pixels and png extension when configured', async () => {
    const { renderer, renderMapPixels, encodeImage, writer } = setup()
    const result = await exportMaterialProject({
      project: project('4k', 'png'),
      projectPath: '/materials/rock.material.json',
      workspace,
      writer,
      renderer,
      encodeImage,
    })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.files[0].path).toBe('/materials/rock/rock_diff_4k.png')
    expect(renderMapPixels.mock.calls[0][2]).toBe(4096)
    expect(encodeImage.mock.calls[0][3]).toBe('png')
  })

  it('blocks export on validation errors without rendering or writing', async () => {
    const { renderer, renderMapPixels, encodeImage, writer } = setup()
    const invalid = project()
    invalid.connections = []
    const result = await exportMaterialProject({
      project: invalid,
      projectPath: '/materials/rock.material.json',
      workspace,
      writer,
      renderer,
      encodeImage,
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/^Export blocked:/)
    expect(writer.ensureDirectory).not.toHaveBeenCalled()
    expect(renderMapPixels).not.toHaveBeenCalled()
    expect(writer.writeFile).not.toHaveBeenCalled()
  })

  it('surfaces render and encode errors with the map label', async () => {
    const { renderer, renderMapPixels, encodeImage, writer } = setup()
    renderMapPixels.mockResolvedValueOnce({
      ok: false,
      error: 'source missing',
    })
    const renderError = await exportMaterialProject({
      project: project(),
      projectPath: '/materials/rock.material.json',
      workspace,
      writer,
      renderer,
      encodeImage,
    })
    expect(renderError.ok).toBe(false)
    if (!renderError.ok) {
      expect(renderError.error).toContain('Base Color / Diffuse')
      expect(renderError.error).toContain('source missing')
    }
    expect(writer.writeFile).not.toHaveBeenCalled()

    const setup2 = setup()
    setup2.encodeImage.mockRejectedValueOnce(new Error('encode boom'))
    const encodeError = await exportMaterialProject({
      project: project(),
      projectPath: '/materials/rock.material.json',
      workspace,
      writer: setup2.writer,
      renderer: setup2.renderer,
      encodeImage: setup2.encodeImage,
    })
    expect(encodeError.ok).toBe(false)
    if (!encodeError.ok) expect(encodeError.error).toContain('encode boom')
    expect(setup2.writer.writeFile).not.toHaveBeenCalled()
  })

  it('surfaces folder creation and write errors', async () => {
    const { renderer, encodeImage, writer } = setup()
    writer.ensureDirectory.mockRejectedValueOnce(new Error('permission denied'))
    const folderError = await exportMaterialProject({
      project: project(),
      projectPath: '/materials/rock.material.json',
      workspace,
      writer,
      renderer,
      encodeImage,
    })
    expect(folderError.ok).toBe(false)
    if (!folderError.ok) expect(folderError.error).toContain('permission denied')

    const setup2 = setup()
    setup2.writer.writeFile.mockRejectedValueOnce(new Error('quota exceeded'))
    const writeError = await exportMaterialProject({
      project: project(),
      projectPath: '/materials/rock.material.json',
      workspace,
      writer: setup2.writer,
      renderer: setup2.renderer,
      encodeImage: setup2.encodeImage,
    })
    expect(writeError.ok).toBe(false)
    if (!writeError.ok) expect(writeError.error).toContain('quota exceeded')
  })

  it('surfaces metadata.json write failures', async () => {
    const { renderer, encodeImage, writer } = setup()
    writer.writeFile
      .mockResolvedValueOnce({ path: '/a', version: 'v1' })
      .mockResolvedValueOnce({ path: '/b', version: 'v1' })
      .mockResolvedValueOnce({ path: '/c', version: 'v1' })
      .mockResolvedValueOnce({ path: '/d', version: 'v1' })
      .mockResolvedValueOnce({ path: '/e', version: 'v1' })
      .mockResolvedValueOnce({ path: '/f', version: 'v1' })
      .mockRejectedValueOnce(new Error('metadata write failed'))
    const result = await exportMaterialProject({
      project: project(),
      projectPath: '/materials/rock.material.json',
      workspace,
      writer,
      renderer,
      encodeImage,
    })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error).toContain('metadata.json')
      expect(result.error).toContain('metadata write failed')
    }
    expect(writer.writeFile).toHaveBeenCalledTimes(7)
  })

  it('exports the same maps, filenames and metadata for material-connected and direct graphs', async () => {
    const direct: MaterialProject = {
      schemaVersion: 1,
      nodes: [
        node('out', 'material-output'),
        node('grad', 'gradient'),
        node('ramp', 'color-ramp'),
      ],
      connections: [
        connect('c1', 'grad', 'out', 'ramp', 'in'),
        connect('c2', 'ramp', 'out', 'out', 'baseColor'),
        connect('c3', 'grad', 'out', 'out', 'roughness'),
      ],
      exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.75 },
    }
    const material: MaterialProject = {
      schemaVersion: 1,
      nodes: [
        node('out', 'material-output'),
        node('grad', 'gradient'),
        node('ramp', 'color-ramp'),
        node('compose', 'compose-material'),
      ],
      connections: [
        connect('c1', 'grad', 'out', 'ramp', 'in'),
        connect('c2', 'ramp', 'out', 'compose', 'baseColor'),
        connect('c3', 'grad', 'out', 'compose', 'roughness'),
        connect('c4', 'compose', 'material', 'out', 'material'),
      ],
      exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.75 },
    }
    const directSetup = setup()
    const materialSetup = setup()
    const directResult = await exportMaterialProject({
      project: direct,
      projectPath: '/materials/rock.material.json',
      workspace,
      writer: directSetup.writer,
      renderer: directSetup.renderer,
      encodeImage: directSetup.encodeImage,
    })
    const materialResult = await exportMaterialProject({
      project: material,
      projectPath: '/materials/rock.material.json',
      workspace,
      writer: materialSetup.writer,
      renderer: materialSetup.renderer,
      encodeImage: materialSetup.encodeImage,
    })
    expect(directResult.ok).toBe(true)
    expect(materialResult.ok).toBe(true)
    if (!directResult.ok || !materialResult.ok) return
    expect(materialResult.files).toEqual(directResult.files)
    expect(materialSetup.renderMapPixels.mock.calls.map((call) => call[1])).toEqual(
      directSetup.renderMapPixels.mock.calls.map((call) => call[1]),
    )
    const directMetadata = JSON.parse(
      new TextDecoder().decode(directSetup.writer.writeFile.mock.calls[6][1]),
    ) as Record<string, unknown>
    const materialMetadata = JSON.parse(
      new TextDecoder().decode(materialSetup.writer.writeFile.mock.calls[6][1]),
    ) as Record<string, unknown>
    delete directMetadata.savedAt
    delete materialMetadata.savedAt
    expect(materialMetadata).toEqual(directMetadata)
  })
})
