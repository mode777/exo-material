import { describe, expect, it } from 'vitest'
import {
  EXPORT_RESOLUTION_PIXELS,
  getExportBaseName,
  getExportFolderPath,
  getMapExportFileName,
  getMapExportPath,
  getMapExportSuffix,
} from './exportPaths'

describe('export paths', () => {
  it('maps resolution settings to square pixel sizes', () => {
    expect(EXPORT_RESOLUTION_PIXELS).toEqual({ '1k': 1024, '2k': 2048, '4k': 4096 })
  })

  it('derives base name and sibling export folder from project path', () => {
    expect(getExportBaseName('/materials/rock.material.json')).toBe('rock')
    expect(getExportFolderPath('/materials/rock.material.json')).toBe('/materials/rock')
    expect(getExportBaseName('/rock.material.json')).toBe('rock')
    expect(getExportFolderPath('/rock.material.json')).toBe('/rock')
    expect(getExportBaseName('materials/rock.material.json')).toBe('rock')
    expect(getExportFolderPath('materials/rock.material.json')).toBe('materials/rock')
    expect(getExportBaseName('/weird.MATERIAL.JSON')).toBe('weird')
    expect(getExportFolderPath('/')).toBe('material')
  })

  it('builds deterministic map file names and paths', () => {
    expect(getMapExportSuffix('baseColor')).toBe('diff')
    expect(getMapExportSuffix('normal')).toBe('nor_gl')
    expect(getMapExportSuffix('roughness')).toBe('rough')
    expect(getMapExportSuffix('metalness')).toBe('metal')
    expect(getMapExportSuffix('ao')).toBe('ao')
    expect(getMapExportSuffix('height')).toBe('disp')
    expect(getMapExportFileName('rock_face_03', 'baseColor', '2k', 'jpg')).toBe(
      'rock_face_03_diff_2k.jpg',
    )
    expect(getMapExportPath('/PolyHaven/rock_face_03.material.json', 'normal', '4k', 'png')).toBe(
      '/PolyHaven/rock_face_03/rock_face_03_nor_gl_4k.png',
    )
  })
})
