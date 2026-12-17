import { describe, expect, it, vi } from 'vitest'
import { registerPluginContributions } from './controller'

describe('plugin controller registration', () => {
  it('registers the material file editor and the native material-sidebar panel', () => {
    const register = vi.fn()
    const registerPanel = vi.fn()
    registerPluginContributions({ register, registerPanel })

    expect(register).toHaveBeenCalledWith({
      glob: '**/*.material.json',
      entry: 'editor.html',
      label: 'Material',
    })
    expect(registerPanel).toHaveBeenCalledWith('material-sidebar')
  })
})
