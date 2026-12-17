import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('..', import.meta.url))
const styles = readFileSync(join(root, 'src/styles.css'), 'utf8')

function ruleBody(source: string, selector: string): string {
  const escaped = selector
    .split(/\s*,\s*/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\s*,\\s*')
  const match = source.match(new RegExp(`${escaped}\\s*\\{([^}]*)\\}`))
  if (!match) throw new Error(`Missing CSS rule for ${selector}`)
  return match[1]
}

function atRuleBody(source: string, header: string): string {
  const start = source.indexOf(header)
  if (start === -1) throw new Error(`Missing at-rule ${header}`)
  const open = source.indexOf('{', start)
  let depth = 0
  for (let index = open; index < source.length; index += 1) {
    const char = source[index]
    if (char === '{') depth += 1
    if (char === '}') {
      depth -= 1
      if (depth === 0) return source.slice(open + 1, index)
    }
  }
  throw new Error(`Unterminated at-rule ${header}`)
}

describe('editor layout contract', () => {
  it('propagates the viewport height chain from the mount root through the app shell', () => {
    expect(ruleBody(styles, 'html, body')).toMatch(/height:\s*100%/)
    const rootRule = ruleBody(styles, '#root')
    expect(rootRule).toMatch(/height:\s*100%/)
    expect(rootRule).toMatch(/min-height:\s*0/)

    const app = ruleBody(styles, '.app')
    expect(app).toMatch(/display:\s*flex/)
    expect(app).toMatch(/flex-direction:\s*column/)
    expect(app).toMatch(/width:\s*100%/)
    expect(app).toMatch(/height:\s*100%/)
    expect(app).toMatch(/min-height:\s*0/)
    expect(app).toMatch(/overflow:\s*hidden/)
  })

  it('keeps the graph canvas bounded and fillable through the flex column', () => {
    const editorFrame = ruleBody(styles, '.editor-frame')
    expect(editorFrame).toMatch(/display:\s*flex/)
    expect(editorFrame).toMatch(/flex-direction:\s*column/)
    expect(editorFrame).toMatch(/flex:\s*1 1 0/)
    expect(editorFrame).toMatch(/min-height:\s*0/)

    const graphEditor = ruleBody(styles, '.graph-editor')
    expect(graphEditor).toMatch(/display:\s*flex/)
    expect(graphEditor).toMatch(/flex-direction:\s*column/)
    expect(graphEditor).toMatch(/flex:\s*1 1 0/)
    expect(graphEditor).toMatch(/min-width:\s*0/)
    expect(graphEditor).toMatch(/min-height:\s*0/)

    const canvas = ruleBody(styles, '.graph-canvas')
    expect(canvas).toMatch(/position:\s*relative/)
    expect(canvas).toMatch(/flex:\s*1 1 0/)
    expect(canvas).toMatch(/min-height:\s*0/)
    expect(canvas).toMatch(/height:\s*auto/)
    expect(canvas).toMatch(/overflow:\s*hidden/)
  })

  it('does not pin the canvas to a fixed short height in the narrow layout', () => {
    const narrow = atRuleBody(styles, '@media (max-width: 860px)')
    expect(narrow).toMatch(/\.app\s*\{[^}]*overflow:\s*auto/)
    expect(narrow).not.toContain('.graph-canvas')
    expect(narrow).not.toMatch(/flex:\s*none/)
    expect(narrow).not.toMatch(/320px/)
    expect(narrow).not.toMatch(/max-height/)
  })

  it('keeps sidebar-app scrollable independently of the height chain', () => {
    const sidebarApp = ruleBody(styles, '.sidebar-app')
    expect(sidebarApp).toMatch(/overflow:\s*auto/)
  })

  it('uses only semantic --exo-* theme tokens', () => {
    expect(styles).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(styles).not.toMatch(/\brgba?\(/)
    const customProperties = [...styles.matchAll(/var\(\s*(--[a-zA-Z0-9-]+)/g)].map((match) => match[1])
    expect(customProperties.length).toBeGreaterThan(0)
    for (const property of customProperties) {
      expect(property.startsWith('--exo-')).toBe(true)
    }
  })
})
