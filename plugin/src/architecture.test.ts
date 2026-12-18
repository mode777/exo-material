import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  scanFrameworkSource,
  scanNodeSource,
  type ArchitectureRules,
} from './test/architectureScanner'

const SOURCE_ROOT = fileURLToPath(new URL('.', import.meta.url))

const RULES: ArchitectureRules = {
  builtinNodeTypes: [
    'noise',
    'voronoi',
    'gradient',
    'checker',
    'image',
    'material',
    'blur',
    'mix',
    'blend-normal',
    'color-ramp',
    'math',
    'channel-split',
    'channel-merge',
    'compose-material',
    'decompose-material',
    'material-output',
  ],
  nodeImportAllowlist: [
    'framework/nodeContract',
    'framework/nodeRegistry',
    'framework/nodeUtils',
    'framework/workspacePicker',
  ],
  categoryLiteralFiles: ['components/GraphEditor.tsx'],
  nodeModuleRoot: 'nodes',
}

function listSourceFiles(directory: string): string[] {
  const entries: string[] = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name)
    if (entry.isDirectory()) {
      entries.push(...listSourceFiles(fullPath))
    } else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) {
      entries.push(relative(SOURCE_ROOT, fullPath).split(sep).join('/'))
    }
  }
  return entries
}

function readSource(file: string): string {
  return readFileSync(join(SOURCE_ROOT, file), 'utf8')
}

const FORBIDDEN_FRAMEWORK = ['.test.ts', '.test.tsx']
function isTestFile(file: string): boolean {
  return FORBIDDEN_FRAMEWORK.some((suffix) => file.endsWith(suffix)) || file.startsWith('test/')
}

describe('architecture boundary scanner', () => {
  it('flags framework imports of node modules and hardcoded node type identifiers', () => {
    const violations = scanFrameworkSource(
      'components/FakePanel.tsx',
      `import { noiseNode } from '../nodes/noise'
const output = getNodeDefinition('material-output')
export function isImage(node: { type: string }) {
  return node.type === 'image'
}
export const registration = { definition: { type: 'noise', category: 'generator' } }
export const category = { category: 'math' }
`,
      RULES,
    )
    expect(violations.map((violation) => violation.line)).toEqual([1, 2, 4, 6, 7])
    expect(violations[0].message).toMatch(/must not import node bundle module/)
    expect(violations[1].message).toMatch(/must not hardcode built-in node type/)
    expect(violations[3].message).toMatch(/must not hardcode built-in node type/)
  })

  it('allows node type and category declarations in allowlisted type/category contexts', () => {
    expect(
      scanFrameworkSource(
        'graph/types.ts',
        `export type NodeCategory = 'generator' | 'math' | 'output'`,
        RULES,
      ),
    ).toEqual([])
    expect(
      scanFrameworkSource(
        'components/GraphEditor.tsx',
        `export const ADD_NODE_CATEGORIES = [{ category: 'math', label: 'Math' }]`,
        RULES,
      ),
    ).toEqual([])
    const wrongFile = scanFrameworkSource(
      'components/Other.tsx',
      `export const categories = [{ category: 'math', label: 'Math' }]`,
      RULES,
    )
    expect(wrongFile).toHaveLength(1)
    expect(wrongFile[0].message).toMatch(/built-in node type identifier "math"/)
  })

  it('allows node modules to import only permitted framework contracts and sibling modules', () => {
    const valid = scanNodeSource(
      'nodes/example.ts',
      `import type { NodeRegistration } from '../framework/nodeContract'
import { registerNode } from '../framework/nodeRegistry'
import { numberParam } from '../framework/nodeUtils'
import { pickWorkspaceFile } from '../framework/workspacePicker'
import { helper } from './helper'
export const value = [registerNode, numberParam, pickWorkspaceFile, helper]
`,
      RULES,
    )
    expect(valid).toEqual([])

    const invalid = scanNodeSource(
      'nodes/example.ts',
      `import { buildPreviewPlan } from '../webgpu/graphPlan'
import { something } from 'react'
import { registerNode } from '../framework/nodeRegistry'
export const value = [buildPreviewPlan, something, registerNode]
`,
      RULES,
    )
    expect(invalid).toHaveLength(2)
    expect(invalid[0].message).toMatch(/outside the permitted contract allowlist/)
    expect(invalid[1].message).toMatch(/external package "react"/)
  })

  it('has no framework production violations in the real source tree', () => {
    const allFiles = listSourceFiles(SOURCE_ROOT)
    const frameworkFiles = allFiles.filter(
      (file) =>
        !isTestFile(file) &&
        !file.startsWith('nodes/') &&
        file !== 'editor.tsx' &&
        file !== 'panel.tsx',
    )
    const violations = frameworkFiles.flatMap((file) =>
      scanFrameworkSource(file, readSource(file), RULES),
    )
    expect(violations).toEqual([])
    expect(frameworkFiles.length).toBeGreaterThan(0)
  })

  it('has no node import violations in the real node bundle', () => {
    const nodeFiles = listSourceFiles(SOURCE_ROOT).filter(
      (file) => file.startsWith('nodes/') && !isTestFile(file),
    )
    const violations = nodeFiles.flatMap((file) =>
      scanNodeSource(file, readSource(file), RULES),
    )
    expect(violations).toEqual([])
    expect(nodeFiles).toContain('nodes/index.ts')
  })
})

describe('architecture documentation', () => {
  it('is linked from README and covers the required architecture topics', () => {
    const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
    const readme = readFileSync(join(repoRoot, 'README.md'), 'utf8')
    expect(readme).toContain('[docs/architecture.md](docs/architecture.md)')
    const docsPath = join(repoRoot, 'docs', 'architecture.md')
    const docs = readFileSync(docsPath, 'utf8')
    for (const topic of [
      'Framework and node boundary',
      'Dependency rules',
      'Registration lifecycle',
      'Output-node capabilities',
      'Node bundle build and startup loading',
      'Adding a node',
      'scripts/factory/checks.sh',
      'npm run build',
      'nodeContract.ts',
      'nodeRegistry.ts',
      'manualChunks',
      'outputNode',
      'defaultRgba',
      'exportSuffix',
      'pbrChannel',
      'paramActions',
      'materialChannels',
      'materialSource',
      'Material port and channel contract',
    ]) {
      expect(docs.toLowerCase()).toContain(topic.toLowerCase())
    }
  })
})
