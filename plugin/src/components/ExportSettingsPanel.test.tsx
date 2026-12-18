// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ExportSettings } from '../graph/types'
import { ExportSettingsPanel } from './ExportSettingsPanel'

afterEach(() => cleanup())

function settings(overrides: Partial<ExportSettings> = {}): ExportSettings {
  return { resolution: '2k', format: 'jpg', jpgQuality: 0.9, ...overrides }
}

describe('ExportSettingsPanel', () => {
  it('renders JPG quality as a slider and editable field and routes edits through onChange', () => {
    const onChange = vi.fn()
    render(<ExportSettingsPanel settings={settings()} onChange={onChange} />)

    const field = screen.getByLabelText('JPG quality') as HTMLInputElement
    const slider = screen.getByRole('slider', { name: 'JPG quality slider' }) as HTMLInputElement
    expect(field.type).toBe('text')
    expect(field.getAttribute('inputmode')).toBe('decimal')
    expect(field.value).toBe('0.9')
    expect(slider.type).toBe('range')
    expect(slider.getAttribute('min')).toBe('0')
    expect(slider.getAttribute('max')).toBe('1')
    expect(slider.getAttribute('step')).toBe('0.05')
    expect(slider.value).toBe('0.9')
    expect(field.disabled).toBe(false)
    expect(slider.disabled).toBe(false)

    fireEvent.change(slider, { target: { value: '0.6' } })
    expect(onChange).toHaveBeenCalledWith({ jpgQuality: 0.6 })

    onChange.mockClear()
    fireEvent.change(field, { target: { value: '0.4' } })
    expect(onChange).toHaveBeenCalledWith({ jpgQuality: 0.4 })
  })

  it('disables both JPG quality controls when the format is PNG', () => {
    render(<ExportSettingsPanel settings={settings({ format: 'png' })} onChange={vi.fn()} />)
    expect(screen.getByLabelText('JPG quality')).toHaveProperty('disabled', true)
    expect(screen.getByRole('slider', { name: 'JPG quality slider' })).toHaveProperty(
      'disabled',
      true,
    )
  })
})
