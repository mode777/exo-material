import { describe, expect, it, vi } from 'vitest'
import {
  deriveMaterialFolder,
  pickMaterialFolder,
  type MaterialFilePicker,
  type MaterialTextReader,
} from './nodes/materialPicker'

const METADATA_PATH = '/PolyHaven/rock_face_03/metadata.json'
const VALID_METADATA = JSON.stringify({
  selection: {
    maps: [
      { key: 'Diffuse', file: 'rock_face_03_diff_2k.jpg' },
      { key: 'nor_gl', file: 'rock_face_03_nor_gl_2k.jpg' },
    ],
  },
})

function readerFor(text: string): ReturnType<typeof vi.fn<MaterialTextReader>> {
  return vi.fn(async (path: string) => ({ path, version: 'v1', text }))
}

describe('deriveMaterialFolder', () => {
  it('derives the containing folder from a rooted metadata.json path', () => {
    expect(deriveMaterialFolder('/PolyHaven/rock_face_03/metadata.json')).toBe(
      '/PolyHaven/rock_face_03',
    )
    expect(deriveMaterialFolder('/metadata.json')).toBe('/')
  })

  it('rejects non-metadata or non-rooted paths', () => {
    expect(deriveMaterialFolder('/PolyHaven/rock_face_03/rock_face_03_diff_2k.jpg')).toBeNull()
    expect(deriveMaterialFolder('/PolyHaven/rock_face_03/other.json')).toBeNull()
    expect(deriveMaterialFolder('PolyHaven/rock_face_03/metadata.json')).toBeNull()
    expect(deriveMaterialFolder('/PolyHaven/rock_face_03/metadata.json/')).toBeNull()
  })
})

describe('pickMaterialFolder', () => {
  it('selects the containing folder after validating metadata without reading map images', async () => {
    const requestFiles = vi.fn<MaterialFilePicker>(async () => [METADATA_PATH])
    const readText = readerFor(VALID_METADATA)

    const result = await pickMaterialFolder(requestFiles, readText)

    expect(result).toEqual({ status: 'selected', folder: '/PolyHaven/rock_face_03' })
    expect(requestFiles).toHaveBeenCalledWith({ multiple: false })
    expect(readText).toHaveBeenCalledTimes(1)
    expect(readText).toHaveBeenCalledWith(METADATA_PATH)
  })

  it('reports cancellation without reading files', async () => {
    const requestFiles = vi.fn<MaterialFilePicker>(async () => [])
    const readText = readerFor(VALID_METADATA)

    expect(await pickMaterialFolder(requestFiles, readText)).toEqual({ status: 'cancelled' })
    expect(readText).not.toHaveBeenCalled()
  })

  it('rejects files whose basename is not metadata.json', async () => {
    const requestFiles = vi.fn<MaterialFilePicker>(async () => [
      '/PolyHaven/rock_face_03/rock_face_03_diff_2k.jpg',
    ])
    const readText = readerFor(VALID_METADATA)

    const result = await pickMaterialFolder(requestFiles, readText)
    expect(result.status).toBe('error')
    if (result.status !== 'error') return
    expect(result.error).toMatch(/metadata\.json/)
    expect(readText).not.toHaveBeenCalled()
  })

  it('reports unreadable metadata and keeps manual entry available', async () => {
    const requestFiles = vi.fn<MaterialFilePicker>(async () => [METADATA_PATH])
    const readText = vi.fn<MaterialTextReader>(async () => {
      throw new Error('not found')
    })

    const result = await pickMaterialFolder(requestFiles, readText)
    expect(result.status).toBe('error')
    if (result.status !== 'error') return
    expect(result.error).toMatch(/Could not read/)
    expect(result.error).toContain(METADATA_PATH)
    expect(result.error).toMatch(/not found/)
    expect(result.error).toMatch(/manually/i)
  })

  it('reports invalid JSON metadata', async () => {
    const requestFiles = vi.fn<MaterialFilePicker>(async () => [METADATA_PATH])
    const readText = readerFor('{ not json')

    const result = await pickMaterialFolder(requestFiles, readText)
    expect(result.status).toBe('error')
    if (result.status !== 'error') return
    expect(result.error).toMatch(/not valid JSON/)
  })

  it('reports metadata without usable maps', async () => {
    const requestFiles = vi.fn<MaterialFilePicker>(async () => [METADATA_PATH])
    const readText = readerFor(JSON.stringify({ selection: { maps: [] } }))

    const result = await pickMaterialFolder(requestFiles, readText)
    expect(result.status).toBe('error')
    if (result.status !== 'error') return
    expect(result.error).toMatch(/no usable map entries/)
  })

  it('reports missing picker support with a manual-entry hint', async () => {
    const readText = readerFor(VALID_METADATA)

    const result = await pickMaterialFolder(undefined, readText)
    expect(result.status).toBe('error')
    if (result.status !== 'error') return
    expect(result.error).toMatch(/not available/i)
    expect(result.error).toMatch(/manually/i)
    expect(readText).not.toHaveBeenCalled()
  })

  it.each([
    ['unsupported-message', /does not support the workspace file picker/i],
    ['permission-denied', /does not have permission/i],
    ['rate-limited', /already pending/i],
    ['closed', /closed/i],
  ])('maps SDK picker error %s to an actionable message', async (code, pattern) => {
    const requestFiles = vi.fn<MaterialFilePicker>(async () => {
      throw Object.assign(new Error('picker failed'), { code })
    })
    const readText = readerFor(VALID_METADATA)

    const result = await pickMaterialFolder(requestFiles, readText)
    expect(result.status).toBe('error')
    if (result.status !== 'error') return
    expect(result.error).toMatch(pattern)
    expect(result.error).toMatch(/manually/i)
    expect(readText).not.toHaveBeenCalled()
  })

  it('includes the underlying message for unexpected picker errors', async () => {
    const requestFiles = vi.fn<MaterialFilePicker>(async () => {
      throw Object.assign(new Error('boom'), { code: 'internal' })
    })
    const readText = readerFor(VALID_METADATA)

    const result = await pickMaterialFolder(requestFiles, readText)
    expect(result.status).toBe('error')
    if (result.status !== 'error') return
    expect(result.error).toMatch(/Could not open the workspace file picker/)
    expect(result.error).toMatch(/boom/)
    expect(result.error).toMatch(/manually/i)
  })
})
