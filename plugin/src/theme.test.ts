import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('..', import.meta.url))

describe('shell theme integration', () => {
  it('imports the SDK theme sheet and follows shell theme changes', () => {
    const source = readFileSync(join(root, 'src/editor.tsx'), 'utf8')
    expect(source).toContain("import '@exo/plugin-sdk/theme.css'")
    expect(source).toContain('followTheme(editor')
    expect(source).toContain("theme === 'high-contrast'")
  })

  it('applies and follows the shell theme in the native panel frame', () => {
    const source = readFileSync(join(root, 'src/panel.tsx'), 'utf8')
    expect(source).toContain("import '@exo/plugin-sdk/theme.css'")
    expect(source).toContain("import './styles.css'")
    expect(source).toContain('followTheme(view')
    expect(source).toContain("theme === 'high-contrast'")
  })

  it('styles the editor with semantic tokens only', () => {
    const styles = readFileSync(join(root, 'src/styles.css'), 'utf8')
    expect(styles).toContain('var(--exo-bg)')
    expect(styles).toContain('var(--exo-fg)')
    expect(styles).toContain('var(--exo-focus)')
    expect(styles).toContain('var(--exo-selection-bg)')
    expect(styles).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(styles).not.toMatch(/\brgba?\(/)
  })
})
