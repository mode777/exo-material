import { describe, expect, it } from 'vitest'
import { getNodeRegistration } from '../framework/nodeRegistry'
import {
  isMaterialOutputPort,
  normalizeMapKey,
  parseMaterialMetadataText,
  resolveMaterialBundle,
  resolveMaterialOutput,
} from '../nodes/materialMetadata'
import { imageMimeType, joinWorkspacePath } from './workspaceSources'

const REFERENCE_METADATA = JSON.stringify({
  selection: {
    format: 'jpg',
    resolution: '2k',
    folder: '/PolyHaven/rock_face_03',
    maps: [
      { key: 'Diffuse', file: 'rock_face_03_diff_2k.jpg' },
      { key: 'nor_gl', file: 'rock_face_03_nor_gl_2k.jpg' },
      { key: 'arm', file: 'rock_face_03_arm_2k.jpg' },
      { key: 'Displacement', file: 'rock_face_03_disp_2k.jpg' },
    ],
  },
})

describe('workspace source metadata resolution', () => {
  it('normalizes common map key variants', () => {
    expect(normalizeMapKey('Diffuse')).toBe('diffuse')
    expect(normalizeMapKey('Base Color')).toBe('diffuse')
    expect(normalizeMapKey('nor_gl')).toBe('normal')
    expect(normalizeMapKey('normal-gl')).toBe('normal')
    expect(normalizeMapKey('ARM')).toBe('arm')
    expect(normalizeMapKey('Rough')).toBe('roughness')
    expect(normalizeMapKey('metalness')).toBe('metalness')
    expect(normalizeMapKey('Ambient Occlusion')).toBe('ao')
    expect(normalizeMapKey('Displacement')).toBe('height')
    expect(normalizeMapKey('Height')).toBe('height')
    expect(normalizeMapKey('unknown')).toBe('unknown')
  })

  it('joins folder and file workspace paths', () => {
    expect(joinWorkspacePath('/PolyHaven/rock_face_03', 'map.jpg')).toBe(
      '/PolyHaven/rock_face_03/map.jpg',
    )
    expect(joinWorkspacePath('/PolyHaven/rock_face_03/', '/nested/map.jpg')).toBe(
      '/PolyHaven/rock_face_03/nested/map.jpg',
    )
    expect(joinWorkspacePath('', 'map.jpg')).toBe('map.jpg')
  })

  it('parses Poly Haven-style metadata and resolves direct maps', () => {
    const parsed = parseMaterialMetadataText(REFERENCE_METADATA)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return
    expect(parsed.metadata.maps.map((entry) => entry.normalized)).toEqual([
      'diffuse',
      'normal',
      'arm',
      'height',
    ])
    const folder = '/PolyHaven/rock_face_03'
    expect(resolveMaterialOutput(parsed.metadata, folder, 'diffuse')).toEqual({
      ok: true,
      source: { path: '/PolyHaven/rock_face_03/rock_face_03_diff_2k.jpg' },
    })
    expect(resolveMaterialOutput(parsed.metadata, folder, 'normal')).toEqual({
      ok: true,
      source: { path: '/PolyHaven/rock_face_03/rock_face_03_nor_gl_2k.jpg' },
    })
    expect(resolveMaterialOutput(parsed.metadata, folder, 'height')).toEqual({
      ok: true,
      source: { path: '/PolyHaven/rock_face_03/rock_face_03_disp_2k.jpg' },
    })
  })

  it('maps packed ARM channels and prefers direct maps when present', () => {
    const parsed = parseMaterialMetadataText(REFERENCE_METADATA)
    if (!parsed.ok) throw new Error(parsed.error)
    const folder = '/PolyHaven/rock_face_03'
    expect(resolveMaterialOutput(parsed.metadata, folder, 'ao')).toEqual({
      ok: true,
      source: { path: `${folder}/rock_face_03_arm_2k.jpg`, channel: 'r' },
    })
    expect(resolveMaterialOutput(parsed.metadata, folder, 'roughness')).toEqual({
      ok: true,
      source: { path: `${folder}/rock_face_03_arm_2k.jpg`, channel: 'g' },
    })
    expect(resolveMaterialOutput(parsed.metadata, folder, 'metalness')).toEqual({
      ok: true,
      source: { path: `${folder}/rock_face_03_arm_2k.jpg`, channel: 'b' },
    })

    const direct = parseMaterialMetadataText(
      JSON.stringify({
        selection: {
          maps: [
            { key: 'arm', file: 'arm.jpg' },
            { key: 'Rough', file: 'rough.jpg' },
          ],
        },
      }),
    )
    if (!direct.ok) throw new Error(direct.error)
    expect(resolveMaterialOutput(direct.metadata, folder, 'roughness')).toEqual({
      ok: true,
      source: { path: `${folder}/rough.jpg` },
    })
  })

  it('reports invalid metadata and missing maps', () => {
    expect(parseMaterialMetadataText('{').ok).toBe(false)
    expect(parseMaterialMetadataText('[]').ok).toBe(false)
    expect(parseMaterialMetadataText('{}').ok).toBe(false)
    expect(parseMaterialMetadataText('{"selection":{}}').ok).toBe(false)
    expect(
      parseMaterialMetadataText(
        '{"selection":{"maps":[{"key":"unknown","file":"x.jpg"}]}}',
      ).ok,
    ).toBe(false)

    const parsed = parseMaterialMetadataText(REFERENCE_METADATA)
    if (!parsed.ok) throw new Error(parsed.error)
    const missingFolder = resolveMaterialOutput(parsed.metadata, ' ', 'diffuse')
    expect(missingFolder.ok).toBe(false)
    const diffuseOnly = parseMaterialMetadataText(
      '{"selection":{"maps":[{"key":"Diffuse","file":"diffuse.jpg"}]}}',
    )
    if (!diffuseOnly.ok) throw new Error(diffuseOnly.error)
    const missingMap = resolveMaterialOutput(diffuseOnly.metadata, '/folder', 'roughness')
    expect(missingMap.ok).toBe(false)
    if (!missingMap.ok) expect(missingMap.error).toContain('does not provide a roughness map')
  })

  it('resolves a material output bundle matching per-map outputs including ARM channels', () => {
    const parsed = parseMaterialMetadataText(REFERENCE_METADATA)
    if (!parsed.ok) throw new Error(parsed.error)
    const folder = '/PolyHaven/rock_face_03'
    const bundle = resolveMaterialBundle(parsed.metadata, folder)
    expect(bundle.ok).toBe(true)
    if (!bundle.ok) return
    expect(bundle.bundle).toEqual({
      baseColor: { path: `${folder}/rock_face_03_diff_2k.jpg` },
      normal: { path: `${folder}/rock_face_03_nor_gl_2k.jpg` },
      roughness: { path: `${folder}/rock_face_03_arm_2k.jpg`, channel: 'g' },
      metalness: { path: `${folder}/rock_face_03_arm_2k.jpg`, channel: 'b' },
      ao: { path: `${folder}/rock_face_03_arm_2k.jpg`, channel: 'r' },
      height: { path: `${folder}/rock_face_03_disp_2k.jpg` },
    })
    for (const [channel, port] of [
      ['baseColor', 'diffuse'],
      ['normal', 'normal'],
      ['roughness', 'roughness'],
      ['metalness', 'metalness'],
      ['ao', 'ao'],
      ['height', 'height'],
    ] as const) {
      const direct = resolveMaterialOutput(parsed.metadata, folder, port)
      expect(direct.ok).toBe(true)
      if (direct.ok) expect(bundle.bundle[channel]).toEqual(direct.source)
    }
  })

  it('omits maps missing from a material folder on the material bundle without error', async () => {
    const diffuseOnly = parseMaterialMetadataText(
      '{"selection":{"maps":[{"key":"Diffuse","file":"diffuse.jpg"}]}}',
    )
    if (!diffuseOnly.ok) throw new Error(diffuseOnly.error)
    const bundle = resolveMaterialBundle(diffuseOnly.metadata, '/folder')
    expect(bundle).toEqual({
      ok: true,
      bundle: { baseColor: { path: '/folder/diffuse.jpg' } },
    })

    const registration = getNodeRegistration('material')
    const materialSource = registration?.materialSource
    const source = registration?.source
    if (!materialSource || !source) throw new Error('Material Input hooks are missing')
    const workspace = {
      readText: async (path: string) => ({
        path,
        version: 'v1',
        text: JSON.stringify({
          selection: { maps: [{ key: 'Diffuse', file: 'diffuse.jpg' }] },
        }),
      }),
    }
    await expect(
      materialSource({
        nodeId: 'mat',
        portId: 'material',
        params: { folder: '/folder' },
        workspace,
      }),
    ).resolves.toEqual({ baseColor: { path: '/folder/diffuse.jpg' } })
    await expect(
      source({
        nodeId: 'mat',
        portId: 'roughness',
        params: { folder: '/folder' },
        workspace,
      }),
    ).rejects.toThrow(/does not provide a roughness map/)
  })

  it('detects supported image MIME types', () => {
    expect(imageMimeType('/a/b.JPG')).toBe('image/jpeg')
    expect(imageMimeType('/a/b.jpeg')).toBe('image/jpeg')
    expect(imageMimeType('/a/b.png')).toBe('image/png')
    expect(imageMimeType('/a/b.webp')).toBe('image/webp')
    expect(imageMimeType('/a/b.bmp')).toBe('image/bmp')
    expect(imageMimeType('/a/b.tif')).toBeNull()
    expect(isMaterialOutputPort('roughness')).toBe(true)
    expect(isMaterialOutputPort('stack')).toBe(false)
  })
})
