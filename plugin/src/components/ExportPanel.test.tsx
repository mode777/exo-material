// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MaterialProject } from '../graph/types'
import { ExportPanel } from './ExportPanel'

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  dispose: vi.fn(),
  exportMaterialProject: vi.fn(),
}))

vi.mock('../webgpu/mapExporter', () => ({
  WebGpuExportRenderer: { create: mocks.create },
}))
vi.mock('../export/exportMaterial', () => ({
  exportMaterialProject: mocks.exportMaterialProject,
}))

const workspace = {
  readText: vi.fn(async (path: string) => ({ path, version: 'v1', text: '{}' })),
  readBinary: vi.fn(async (path: string) => ({
    path,
    version: 'v1',
    bytes: new ArrayBuffer(0),
  })),
}
const writer = {
  ensureDirectory: vi.fn(async () => undefined),
  writeFile: vi.fn(async (path: string) => ({ path, version: 'v1' })),
}

const project: MaterialProject = {
  schemaVersion: 1,
  nodes: [
    { id: 'mat', type: 'material', x: 0, y: 0, params: { folder: '/rocks' } },
    { id: 'out', type: 'material-output', x: 300, y: 0, params: {} },
  ],
  connections: [
    { id: 'c1', from: { nodeId: 'mat', portId: 'diffuse' }, to: { nodeId: 'out', portId: 'baseColor' } },
  ],
  exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
}

beforeEach(() => {
  mocks.create.mockReset()
  mocks.dispose.mockReset()
  mocks.exportMaterialProject.mockReset()
  mocks.create.mockResolvedValue({
    renderMapPixels: vi.fn(),
    dispose: mocks.dispose,
  })
  mocks.exportMaterialProject.mockResolvedValue({
    ok: true,
    folder: '/materials/rock',
    metadataPath: '/materials/rock/metadata.json',
    files: [
      {
        map: 'baseColor',
        mapLabel: 'Base Color / Diffuse',
        path: '/materials/rock/rock_diff_2k.jpg',
        width: 2048,
        height: 2048,
        format: 'jpg',
        bytes: 123,
      },
      {
        map: 'normal',
        mapLabel: 'Normal (OpenGL)',
        path: '/materials/rock/rock_nor_gl_2k.jpg',
        width: 2048,
        height: 2048,
        format: 'jpg',
        bytes: 456,
      },
      {
        map: 'roughness',
        mapLabel: 'Roughness',
        path: '/materials/rock/rock_rough_2k.jpg',
        width: 2048,
        height: 2048,
        format: 'jpg',
        bytes: 456,
      },
      {
        map: 'metalness',
        mapLabel: 'Metalness',
        path: '/materials/rock/rock_metal_2k.jpg',
        width: 2048,
        height: 2048,
        format: 'jpg',
        bytes: 456,
      },
      {
        map: 'ao',
        mapLabel: 'AO',
        path: '/materials/rock/rock_ao_2k.jpg',
        width: 2048,
        height: 2048,
        format: 'jpg',
        bytes: 456,
      },
      {
        map: 'height',
        mapLabel: 'Height / Displacement',
        path: '/materials/rock/rock_disp_2k.jpg',
        width: 2048,
        height: 2048,
        format: 'jpg',
        bytes: 456,
      },
    ],
  })
})

afterEach(() => cleanup())

describe('ExportPanel', () => {
  it('exports a Material Output project with defaulted slots and disposes the renderer', async () => {
    render(
      <ExportPanel
        project={project}
        projectPath="/materials/rock.material.json"
        workspace={workspace}
        writer={writer}
      />,
    )
    expect(screen.getByText('Target folder: /materials/rock')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Export maps' }))

    expect(
      await screen.findByText('Exported 6 maps and metadata.json to /materials/rock.'),
    ).toBeTruthy()
    expect(mocks.create).toHaveBeenCalledTimes(1)
    expect(mocks.exportMaterialProject).toHaveBeenCalledWith(
      expect.objectContaining({
        project,
        projectPath: '/materials/rock.material.json',
        workspace,
        writer,
        renderer: expect.objectContaining({ renderMapPixels: expect.any(Function) }),
        encodeImage: expect.any(Function),
      }),
    )
    expect(mocks.dispose).toHaveBeenCalledTimes(1)
  })

  it('shows export errors and still disposes the renderer', async () => {
    mocks.exportMaterialProject.mockResolvedValue({
      ok: false,
      error: 'Export blocked: Graph validation failed',
    })
    render(
      <ExportPanel
        project={project}
        projectPath="/materials/rock.material.json"
        workspace={workspace}
        writer={writer}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Export maps' }))
    expect((await screen.findByRole('alert')).textContent).toContain('Export blocked')
    expect(mocks.dispose).toHaveBeenCalledTimes(1)
  })

  it('shows WebGPU initialization failure without calling export', async () => {
    mocks.create.mockRejectedValueOnce(new Error('WebGPU is not available.'))
    render(
      <ExportPanel
        project={project}
        projectPath="/materials/rock.material.json"
        workspace={workspace}
        writer={writer}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Export maps' }))
    expect((await screen.findByRole('alert')).textContent).toContain('WebGPU is not available')
    expect(mocks.exportMaterialProject).not.toHaveBeenCalled()
    expect(mocks.dispose).not.toHaveBeenCalled()
  })
})
