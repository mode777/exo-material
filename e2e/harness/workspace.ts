import type {
  FileMetadata,
  ShellErrorCode,
  WorkspaceFileStat,
  WorkspaceFileWriteOptions,
  WorkspaceFileWriteResult,
} from '@exo/plugin-sdk'

export const WORKSPACE_NAME = 'Exo Material E2E Workspace'
export const VALID_FIXTURE_PATH = '/valid.material.json'
export const INVALID_FIXTURE_PATH = '/invalid.material.json'

const MAX_WORKSPACE_FILE_BYTES = 8 * 1024 * 1024
const INITIAL_MTIME = 1_700_000_000_000

export class ShellRequestError extends Error {
  constructor(
    readonly code: ShellErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'ShellRequestError'
  }
}

type StoredContent = { text: string } | { bytes: Uint8Array }

interface WorkspaceFileRecord {
  path: string
  content: StoredContent
  mtime: number
  version: string
}

export interface WorkspaceFileSummary {
  path: string
  version: string
  size: number
  mtime: number
  text?: string
  byteLength?: number
}

export interface WorkspaceFixtures {
  valid: string
  invalid: string
}

function normalizePath(input: string): string {
  if (typeof input !== 'string' || input.length === 0) {
    throw new ShellRequestError('protocol-violation', 'A workspace path is required.')
  }
  let value = input.replace(/\\/g, '/')
  if (!value.startsWith('/')) value = `/${value}`
  value = value.replace(/\/+/g, '/')
  if (value.length > 1) value = value.replace(/\/+$/, '')
  return value
}

function parentPath(path: string): string {
  if (path === '/') return '/'
  const index = path.lastIndexOf('/')
  return index <= 0 ? '/' : path.slice(0, index)
}

function fileName(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

function directoryName(path: string): string {
  const index = path.lastIndexOf('/')
  return index <= 0 ? '/' : path.slice(0, index)
}

function encodeText(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

function toBytes(content: StoredContent): Uint8Array {
  return 'text' in content ? encodeText(content.text) : content.bytes
}

export class FakeWorkspace {
  private files = new Map<string, WorkspaceFileRecord>()
  private directories = new Set<string>()
  private selections: string[][] = []
  private versionCounter = 0
  private mtimeCounter = INITIAL_MTIME

  constructor(private readonly fixtures: WorkspaceFixtures) {
    this.reset()
  }

  reset(): void {
    this.files.clear()
    this.directories.clear()
    this.selections = []
    this.versionCounter = 0
    this.mtimeCounter = INITIAL_MTIME
    this.directories.add('/')
    this.seedTextFile(VALID_FIXTURE_PATH, this.fixtures.valid)
    this.seedTextFile(INVALID_FIXTURE_PATH, this.fixtures.invalid)
  }

  private seedTextFile(path: string, text: string): void {
    this.ensureParentDirectories(path)
    this.files.set(path, {
      path,
      content: { text },
      mtime: this.nextMtime(),
      version: this.nextVersion(),
    })
  }

  private nextVersion(): string {
    this.versionCounter += 1
    return `v${this.versionCounter}`
  }

  private nextMtime(): number {
    this.mtimeCounter += 1000
    return this.mtimeCounter
  }

  private ensureParentDirectories(path: string): void {
    let current = parentPath(path)
    for (;;) {
      this.directories.add(current)
      if (current === '/') break
      current = parentPath(current)
    }
  }

  hasFile(path: string): boolean {
    return this.files.has(normalizePath(path))
  }

  getFile(path: string): WorkspaceFileRecord | undefined {
    return this.files.get(normalizePath(path))
  }

  readFile(
    path: string,
    encoding: 'utf8' | 'binary',
  ):
    | { path: string; version: string; text: string }
    | { path: string; version: string; bytes: ArrayBuffer } {
    const normalized = normalizePath(path)
    const record = this.files.get(normalized)
    if (!record) {
      if (this.directories.has(normalized)) {
        throw new ShellRequestError('not-a-file', `Path "${normalized}" is a directory.`)
      }
      throw new ShellRequestError('not-found', `Workspace file not found: ${normalized}`)
    }
    if (encoding === 'binary') {
      const bytes = toBytes(record.content)
      const copy = new Uint8Array(bytes.byteLength)
      copy.set(bytes)
      return { path: normalized, version: record.version, bytes: copy.buffer }
    }
    const text =
      'text' in record.content
        ? record.content.text
        : new TextDecoder().decode(record.content.bytes)
    return { path: normalized, version: record.version, text }
  }

  writeFile(
    path: string,
    content: { text: string } | { bytes: ArrayBuffer | ArrayBufferView },
    options: WorkspaceFileWriteOptions = {},
  ): WorkspaceFileWriteResult {
    const normalized = normalizePath(path)
    const create = options.create !== false
    const replace = options.replace !== false
    const existing = this.files.get(normalized)
    if (this.directories.has(normalized)) {
      throw new ShellRequestError('already-exists', `Path "${normalized}" is a directory.`)
    }
    if (existing && !replace) {
      throw new ShellRequestError('already-exists', `Workspace file already exists: ${normalized}`)
    }
    if (!existing && !create) {
      throw new ShellRequestError('not-found', `Workspace file not found: ${normalized}`)
    }
    if (
      existing &&
      options.expectedVersion !== undefined &&
      existing.version !== options.expectedVersion
    ) {
      throw new ShellRequestError(
        'conflict',
        `Workspace file "${normalized}" changed from version ${options.expectedVersion} to ${existing.version}.`,
      )
    }

    let stored: StoredContent
    if ('text' in content && typeof content.text === 'string') {
      if (encodeText(content.text).byteLength > MAX_WORKSPACE_FILE_BYTES) {
        throw new ShellRequestError(
          'too-large',
          `Workspace files are limited to ${MAX_WORKSPACE_FILE_BYTES} bytes.`,
        )
      }
      stored = { text: content.text }
    } else if ('bytes' in content) {
      const raw = content.bytes
      let bytes: Uint8Array
      if (raw instanceof ArrayBuffer) {
        bytes = new Uint8Array(raw.slice(0))
      } else if (ArrayBuffer.isView(raw)) {
        bytes = new Uint8Array(raw.byteLength)
        bytes.set(new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength))
      } else {
        throw new ShellRequestError(
          'protocol-violation',
          'Workspace write content must be text or bytes.',
        )
      }
      if (bytes.byteLength > MAX_WORKSPACE_FILE_BYTES) {
        throw new ShellRequestError(
          'too-large',
          `Workspace files are limited to ${MAX_WORKSPACE_FILE_BYTES} bytes.`,
        )
      }
      stored = { bytes }
    } else {
      throw new ShellRequestError(
        'protocol-violation',
        'Workspace write content must be text or bytes.',
      )
    }

    this.ensureParentDirectories(normalized)
    const version = this.nextVersion()
    this.files.set(normalized, {
      path: normalized,
      content: stored,
      mtime: this.nextMtime(),
      version,
    })
    return { path: normalized, version }
  }

  mkdir(path: string, options: { recursive?: boolean } = {}): { path: string } {
    const normalized = normalizePath(path)
    if (this.files.has(normalized)) {
      throw new ShellRequestError('already-exists', `Path "${normalized}" is a file.`)
    }
    if (normalized === '/') return { path: '/' }
    if (options.recursive === true) {
      let current = normalized
      for (;;) {
        this.directories.add(current)
        if (current === '/') break
        current = parentPath(current)
      }
      return { path: normalized }
    }
    const parent = parentPath(normalized)
    if (!this.directories.has(parent)) {
      throw new ShellRequestError('not-found', `Parent directory not found: ${parent}`)
    }
    this.directories.add(normalized)
    return { path: normalized }
  }

  stat(path: string): WorkspaceFileStat {
    const normalized = normalizePath(path)
    const record = this.files.get(normalized)
    if (record) {
      return {
        path: normalized,
        kind: 'file',
        size: toBytes(record.content).byteLength,
        version: record.version,
      }
    }
    if (this.directories.has(normalized)) {
      return { path: normalized, kind: 'directory' }
    }
    throw new ShellRequestError('not-found', `Workspace path not found: ${normalized}`)
  }

  queueFileSelection(paths: string | string[]): void {
    const list = Array.isArray(paths) ? paths : [paths]
    this.selections.push(list.map((path) => normalizePath(path)))
  }

  nextFileSelection(multiple: boolean): string[] {
    const next = this.selections.shift() ?? []
    return multiple ? [...next] : next.slice(0, 1)
  }

  fileMetadata(path: string): FileMetadata {
    const normalized = normalizePath(path)
    const record = this.files.get(normalized)
    if (!record) {
      throw new ShellRequestError('not-found', `Workspace file not found: ${normalized}`)
    }
    const metadata: FileMetadata = {
      path: normalized,
      name: fileName(normalized),
      dir: directoryName(normalized),
      size: toBytes(record.content).byteLength,
      mtime: record.mtime,
      version: record.version,
    }
    if (normalized.toLowerCase().endsWith('.json')) metadata.languageHint = 'json'
    return metadata
  }

  describe(): WorkspaceFileSummary[] {
    return [...this.files.values()]
      .sort((a, b) => a.path.localeCompare(b.path))
      .map((record) => {
        const size = toBytes(record.content).byteLength
        if ('text' in record.content) {
          return {
            path: record.path,
            version: record.version,
            size,
            mtime: record.mtime,
            text: record.content.text,
          }
        }
        return {
          path: record.path,
          version: record.version,
          size,
          mtime: record.mtime,
          byteLength: record.content.bytes.byteLength,
        }
      })
  }

  describeOne(path: string): WorkspaceFileSummary {
    const normalized = normalizePath(path)
    const record = this.files.get(normalized)
    if (!record) {
      if (this.directories.has(normalized)) {
        throw new ShellRequestError('not-a-file', `Path "${normalized}" is a directory.`)
      }
      throw new ShellRequestError('not-found', `Workspace file not found: ${normalized}`)
    }
    const size = toBytes(record.content).byteLength
    if ('text' in record.content) {
      return {
        path: record.path,
        version: record.version,
        size,
        mtime: record.mtime,
        text: record.content.text,
      }
    }
    return {
      path: record.path,
      version: record.version,
      size,
      mtime: record.mtime,
      byteLength: record.content.bytes.byteLength,
    }
  }

  describeDirectories(): string[] {
    return [...this.directories].sort()
  }
}
