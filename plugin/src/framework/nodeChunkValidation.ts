export interface BundleChunk {
  type?: string
  fileName: string
  name?: string
  isEntry?: boolean
  facadeModuleId?: string | null
  imports?: string[]
  dynamicImports?: string[]
  modules?: Record<string, unknown>
}

export interface NodeChunkValidationOptions {
  entryModules: string[]
  nodeModuleMarker?: string
  expectedNodeModules?: string[]
}

export type NodeChunkValidationResult =
  | { ok: true; nodeChunkFileName: string }
  | { ok: false; error: string }

function normalizePath(value: string): string {
  return value.replace(/\\/g, '/')
}

function moduleIds(chunk: BundleChunk): string[] {
  return Object.keys(chunk.modules ?? {}).map(normalizePath)
}

function entryChunkFor(chunks: BundleChunk[], entryModule: string): BundleChunk | undefined {
  const normalizedEntry = normalizePath(entryModule)
  const baseName = normalizedEntry.slice(normalizedEntry.lastIndexOf('/') + 1)
  const chunkName = baseName.replace(/\.[^.]+$/, '')
  return chunks.find((chunk) => {
    const facade = chunk.facadeModuleId ? normalizePath(chunk.facadeModuleId) : ''
    return Boolean(chunk.isEntry) && (facade.endsWith(normalizedEntry) || chunk.name === chunkName)
  })
}

export function validateNodeChunkBundle(
  chunks: ReadonlyArray<BundleChunk>,
  options: NodeChunkValidationOptions,
): NodeChunkValidationResult {
  const marker = normalizePath(options.nodeModuleMarker ?? '/src/nodes/')
  const productionChunks = chunks.filter((chunk) => chunk.type === undefined || chunk.type === 'chunk')

  const chunksWithNodeModules = productionChunks.filter((chunk) =>
    moduleIds(chunk).some((id) => id.includes(marker)),
  )
  if (chunksWithNodeModules.length === 0) {
    return { ok: false, error: 'The production bundle is missing the separate node chunk.' }
  }

  if (chunksWithNodeModules.some((chunk) => chunk.isEntry)) {
    return {
      ok: false,
      error: 'Built-in node modules must be emitted in a separate chunk, not inside an entry chunk.',
    }
  }

  if (chunksWithNodeModules.length > 1) {
    return {
      ok: false,
      error: 'Built-in node modules must be grouped into a single node chunk.',
    }
  }

  const nodeChunk = chunksWithNodeModules[0]
  const nodeModules = moduleIds(nodeChunk)
  for (const expected of options.expectedNodeModules ?? []) {
    const normalizedExpected = normalizePath(expected)
    if (!nodeModules.some((id) => id.endsWith(normalizedExpected))) {
      return {
        ok: false,
        error: `Node chunk "${nodeChunk.fileName}" does not contain built-in node module "${normalizedExpected}".`,
      }
    }
  }

  for (const entryModule of options.entryModules) {
    const entryChunk = entryChunkFor(productionChunks, entryModule)
    if (!entryChunk) {
      return { ok: false, error: `Entry chunk for "${entryModule}" was not found.` }
    }
    const loadedChunks = [
      ...(entryChunk.imports ?? []),
      ...(entryChunk.dynamicImports ?? []),
    ]
    if (!loadedChunks.includes(nodeChunk.fileName)) {
      return {
        ok: false,
        error: `Entry "${normalizePath(entryModule)}" does not load node chunk "${nodeChunk.fileName}".`,
      }
    }
  }

  return { ok: true, nodeChunkFileName: nodeChunk.fileName }
}
