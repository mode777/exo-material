import { describe, expect, it } from 'vitest'
import {
  validateNodeChunkBundle,
  type BundleChunk,
} from './nodeChunkValidation'

const baseOptions = {
  entryModules: ['/src/editor.tsx', '/src/panel.tsx'],
  nodeModuleMarker: '/src/nodes/',
  expectedNodeModules: ['/src/nodes/index.ts', '/src/nodes/noise.ts'],
}

function validChunks(): BundleChunk[] {
  return [
    {
      type: 'chunk',
      fileName: 'assets/nodes-123.js',
      name: 'nodes',
      isEntry: false,
      imports: [],
      modules: {
        '/repo/plugin/src/nodes/index.ts': {},
        '/repo/plugin/src/nodes/noise.ts': {},
      },
    },
    {
      type: 'chunk',
      fileName: 'assets/editor-123.js',
      name: 'editor',
      isEntry: true,
      facadeModuleId: '/repo/plugin/src/editor.tsx',
      imports: ['assets/nodes-123.js'],
      modules: { '/repo/plugin/src/editor.tsx': {} },
    },
    {
      type: 'chunk',
      fileName: 'assets/panel-123.js',
      name: 'panel',
      isEntry: true,
      facadeModuleId: '/repo/plugin/src/panel.tsx',
      imports: ['assets/nodes-123.js'],
      modules: { '/repo/plugin/src/panel.tsx': {} },
    },
  ]
}

describe('node chunk production assertion', () => {
  it('accepts a separate node chunk loaded by editor and panel entries', () => {
    expect(validateNodeChunkBundle(validChunks(), baseOptions)).toEqual({
      ok: true,
      nodeChunkFileName: 'assets/nodes-123.js',
    })
  })

  it('rejects a missing node chunk', () => {
    const chunks = validChunks().filter((chunk) => chunk.name !== 'nodes')
    expect(validateNodeChunkBundle(chunks, baseOptions)).toEqual({
      ok: false,
      error: 'The production bundle is missing the separate node chunk.',
    })
  })

  it('rejects built-in node modules bundled into an entry chunk', () => {
    const chunks = validChunks()
    chunks[1].isEntry = true
    chunks[1].modules = {
      ...chunks[1].modules,
      '/repo/plugin/src/nodes/noise.ts': {},
    }
    chunks[1].imports = []
    chunks.pop()
    expect(validateNodeChunkBundle(chunks, baseOptions).ok).toBe(false)
    const result = validateNodeChunkBundle(chunks, baseOptions)
    if (!result.ok) expect(result.error).toMatch(/separate chunk/)
  })

  it('rejects a node chunk missing built-in modules', () => {
    const chunks = validChunks()
    chunks[0].modules = { '/repo/plugin/src/nodes/index.ts': {} }
    const result = validateNodeChunkBundle(chunks, baseOptions)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/does not contain built-in node module/)
  })

  it('rejects entries that do not load the node chunk', () => {
    const chunks = validChunks()
    chunks[2].imports = []
    const result = validateNodeChunkBundle(chunks, baseOptions)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/does not load node chunk/)
  })

  it('rejects node modules split across multiple chunks', () => {
    const chunks = validChunks()
    chunks.push({
      type: 'chunk',
      fileName: 'assets/extra-123.js',
      name: 'extra',
      isEntry: false,
      modules: { '/repo/plugin/src/nodes/noise.ts': {} },
    })
    const result = validateNodeChunkBundle(chunks, baseOptions)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error).toMatch(/grouped into a single node chunk/)
  })
})
