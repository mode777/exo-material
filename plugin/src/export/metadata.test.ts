import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { buildMaterialMetadata, md5Hex } from './metadata'

function utf8(value: string): Uint8Array {
  return new TextEncoder().encode(value)
}

describe('md5Hex', () => {
  it('matches standard MD5 vectors', () => {
    expect(md5Hex(utf8(''))).toBe('d41d8cd98f00b204e9800998ecf8427e')
    expect(md5Hex(utf8('a'))).toBe('0cc175b9c0f1b6a831c399e269772661')
    expect(md5Hex(utf8('abc'))).toBe('900150983cd24fb0d6963f7d28e17f72')
    expect(md5Hex(utf8('hello'))).toBe('5d41402abc4b2a76b9719d911017c592')
    expect(md5Hex(new Uint8Array([0, 1, 2, 255]))).toBe('0416dab819887333af831f8c765ac2ae')
  })
})

describe('buildMaterialMetadata', () => {
  it('builds reference-compatible metadata for exported maps', () => {
    const baseColorBytes = new Uint8Array([1, 2, 3])
    const roughBytes = new Uint8Array([4, 5])
    const metadata = buildMaterialMetadata({
      projectPath: '/materials/rock.material.json',
      resolution: '2k',
      format: 'jpg',
      savedAt: '2026-12-15T00:00:00.000Z',
      maps: [
        { map: 'baseColor', path: '/materials/rock/rock_diff_2k.jpg', bytes: baseColorBytes },
        { map: 'roughness', path: '/materials/rock/rock_rough_2k.jpg', bytes: roughBytes },
      ],
    })

    expect(metadata).toMatchObject({
      schemaVersion: 1,
      generator: {
        name: 'Exo Material',
        pluginId: 'com.mode777.exomaterial',
        version: '0.1.0',
      },
      savedAt: '2026-12-15T00:00:00.000Z',
      source: { provider: 'Exo Material', assetId: 'rock' },
      selection: {
        format: 'jpg',
        resolution: '2k',
        folder: '/materials/rock',
        maps: [
          {
            key: 'baseColor',
            label: 'Base Color / Diffuse',
            file: 'rock_diff_2k.jpg',
            format: 'jpg',
            resolution: '2k',
            size: 3,
            url: '/materials/rock/rock_diff_2k.jpg',
            md5: md5Hex(baseColorBytes),
          },
          {
            key: 'roughness',
            label: 'Roughness',
            file: 'rock_rough_2k.jpg',
            format: 'jpg',
            resolution: '2k',
            size: 2,
            url: '/materials/rock/rock_rough_2k.jpg',
            md5: md5Hex(roughBytes),
          },
        ],
      },
      asset: {
        name: 'rock',
        categories: ['generated'],
        tags: [],
        description: 'Material exported by Exo Material.',
      },
    })
    expect(metadata.files.baseColor?.['2k']?.jpg).toEqual({
      size: 3,
      url: '/materials/rock/rock_diff_2k.jpg',
      md5: md5Hex(baseColorBytes),
    })
    expect(metadata.files.roughness?.['2k']?.jpg).toEqual({
      size: 2,
      url: '/materials/rock/rock_rough_2k.jpg',
      md5: md5Hex(roughBytes),
    })
  })

  it('contains the reference top-level structure', () => {
    const referencePath = fileURLToPath(new URL('../../../ref/metadata.json', import.meta.url))
    const reference = JSON.parse(readFileSync(referencePath, 'utf8')) as Record<string, unknown>
    const metadata = buildMaterialMetadata({
      projectPath: '/materials/rock.material.json',
      resolution: '2k',
      format: 'jpg',
      maps: [
        { map: 'baseColor', path: '/materials/rock/rock_diff_2k.jpg', bytes: new Uint8Array([1]) },
      ],
      savedAt: '2026-12-15T00:00:00.000Z',
    }) as unknown as Record<string, unknown>
    for (const key of Object.keys(reference)) {
      expect(metadata).toHaveProperty(key)
    }
    const referenceSelection = reference.selection as Record<string, unknown>
    expect(metadata.selection).toHaveProperty('format')
    expect(metadata.selection).toHaveProperty('resolution')
    expect(metadata.selection).toHaveProperty('folder')
    expect(metadata.selection).toHaveProperty('maps')
    expect(referenceSelection).toHaveProperty('maps')
  })
})
