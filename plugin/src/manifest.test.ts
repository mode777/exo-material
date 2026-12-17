import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('..', import.meta.url))

function read(path: string): string {
  return readFileSync(join(root, path), 'utf8')
}

function productionSources(directory = 'src'): string[] {
  return readdirSync(join(root, directory), { withFileTypes: true }).flatMap((entry) => {
    const path = `${directory}/${entry.name}`
    if (entry.isDirectory()) return productionSources(path)
    if (!entry.isFile() || path.endsWith('.test.ts') || path.endsWith('.test.tsx')) return []
    return [path]
  })
}

describe('manifest and plugin protocol boundaries', () => {
  it('declares the Exo Material identity, permissions and material editor contribution', () => {
    const manifest = JSON.parse(read('public/exo-manifest.json')) as {
      schemaVersion: number
      id: string
      name: string
      version: string
      description: string
      publisher: { name: string }
      engines: { exo: string }
      runtime: { entry: string }
      permissions: string[]
      contributes: {
        fileEditors: Array<{
          glob: string
          entry: string
          label: string
          priority: number
          rendering: string
        }>
        panels: Array<{
          id: string
          title: string
          entry: string
          location: string
        }>
      }
    }
    expect(manifest).toMatchObject({
      schemaVersion: 1,
      id: 'com.mode777.exomaterial',
      name: 'Exo Material',
      version: '0.1.0',
      description: 'Node-based material editor for Exo.',
      publisher: { name: 'mode777' },
      engines: { exo: '>=0.14.0' },
      runtime: { entry: 'plugin.html' },
      permissions: ['workspace:read', 'workspace:write', 'workspace:files', 'events:subscribe'],
    })
    expect(manifest.contributes.fileEditors).toEqual([
      {
        glob: '**/*.material.json',
        entry: 'editor.html',
        label: 'Material',
        priority: 50,
        rendering: 'frame',
      },
    ])
    expect(manifest.contributes.panels).toEqual([
      {
        id: 'material-sidebar',
        title: 'Material',
        entry: 'panel.html',
        location: 'secondary',
      },
    ])
    expect(existsSync(join(root, manifest.runtime.entry))).toBe(true)
    for (const editor of manifest.contributes.fileEditors) {
      expect(existsSync(join(root, editor.entry))).toBe(true)
    }
    for (const panel of manifest.contributes.panels) {
      expect(existsSync(join(root, panel.entry))).toBe(true)
    }
  })

  it('contains no hand-written protocol plumbing', () => {
    const sources = [...productionSources(), 'plugin.html', 'editor.html', 'panel.html']
    const banned = ['postMessage', "addEventListener('message')", 'exo: 1', 'plugin/ready']
    const violations = sources.flatMap((path) => {
      const source = read(path)
      return banned
        .filter((marker) => source.includes(marker))
        .map((marker) => `${path}: ${marker}`)
    })
    expect(violations).toEqual([])
  })
})
