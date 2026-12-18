// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  NumericControl,
  parseFiniteNumber,
  resolveNumericRange,
  type NumericRangeOptions,
} from './NumericControl'

afterEach(() => cleanup())

function ControlledNumericControl({
  initial,
  onChange,
  ...range
}: NumericRangeOptions & {
  initial: number
  label: string
  onChange?: (value: number) => void
}) {
  const [value, setValue] = useState(initial)
  return (
    <NumericControl
      {...range}
      label="Opacity"
      value={value}
      onChange={(next) => {
        onChange?.(next)
        setValue(next)
      }}
    />
  )
}

describe('resolveNumericRange', () => {
  it('honors explicit bounds and step values', () => {
    expect(resolveNumericRange({ min: 0, max: 1, step: 0.05 })).toEqual({
      min: 0,
      max: 1,
      step: 0.05,
    })
  })

  it('derives deterministic fallback bounds and default steps for missing bounds', () => {
    expect(resolveNumericRange({ min: 1, step: 1, defaultValue: 8 })).toEqual({
      min: 1,
      max: 11,
      step: 1,
    })
    expect(resolveNumericRange({ max: 1, step: 0.05 })).toEqual({
      min: 0,
      max: 1,
      step: 0.05,
    })
    expect(resolveNumericRange({ step: 0.1, defaultValue: 0.5 })).toEqual({
      min: 0,
      max: 1,
      step: 0.1,
    })
    expect(resolveNumericRange({ min: 2 })).toEqual({ min: 2, max: 12, step: 1 })
  })

  it('parses only finite decimal drafts', () => {
    expect(parseFiniteNumber('0.5')).toBe(0.5)
    expect(parseFiniteNumber('-2')).toBe(-2)
    expect(parseFiniteNumber('1e3')).toBe(1000)
    expect(parseFiniteNumber('')).toBeNull()
    expect(parseFiniteNumber('-')).toBeNull()
    expect(parseFiniteNumber('abc')).toBeNull()
    expect(parseFiniteNumber('Infinity')).toBeNull()
  })
})

describe('NumericControl', () => {
  it('renders a range slider and editable field with explicit bounds and accessible names', () => {
    render(
      <NumericControl
        label="Opacity"
        value={0.5}
        min={0}
        max={1}
        step={0.05}
        onChange={vi.fn()}
      />,
    )
    const field = screen.getByLabelText('Opacity') as HTMLInputElement
    const slider = screen.getByRole('slider', { name: 'Opacity slider' }) as HTMLInputElement
    expect(field.tagName).toBe('INPUT')
    expect(field.type).toBe('text')
    expect(field.getAttribute('inputmode')).toBe('decimal')
    expect(field.value).toBe('0.5')
    expect(slider.type).toBe('range')
    expect(slider.getAttribute('min')).toBe('0')
    expect(slider.getAttribute('max')).toBe('1')
    expect(slider.getAttribute('step')).toBe('0.05')
    expect(slider.value).toBe('0.5')
    expect(slider.hasAttribute('disabled')).toBe(false)
  })

  it('emits numeric values from slider changes', () => {
    const onChange = vi.fn()
    render(
      <NumericControl
        label="Opacity"
        value={0.5}
        min={0}
        max={1}
        step={0.05}
        onChange={onChange}
      />,
    )
    fireEvent.change(screen.getByRole('slider', { name: 'Opacity slider' }), {
      target: { value: '0.75' },
    })
    expect(onChange).toHaveBeenCalledWith(0.75)
    expect(typeof onChange.mock.calls[0][0]).toBe('number')
  })

  it('derives slider fallback bounds while accepting typed values beyond slider bounds', () => {
    const onChange = vi.fn()
    render(
      <ControlledNumericControl
        initial={0.5}
        label="Opacity"
        min={0}
        max={1}
        step={0.05}
        onChange={onChange}
      />,
    )
    const field = screen.getByLabelText('Opacity') as HTMLInputElement
    const slider = screen.getByRole('slider', { name: 'Opacity slider' }) as HTMLInputElement
    fireEvent.change(field, { target: { value: '2.5' } })
    expect(onChange).toHaveBeenCalledWith(2.5)
    expect(field.value).toBe('2.5')
    expect(slider.value).toBe('1')
  })

  it('renders fallback ranges for missing bounds without restricting typed values', () => {
    const { rerender } = render(
      <NumericControl
        label="Scale"
        value={8}
        min={1}
        step={1}
        defaultValue={8}
        onChange={vi.fn()}
      />,
    )
    const slider = screen.getByRole('slider', { name: 'Scale slider' }) as HTMLInputElement
    expect(slider.getAttribute('min')).toBe('1')
    expect(slider.getAttribute('max')).toBe('11')
    expect(slider.getAttribute('step')).toBe('1')

    rerender(
      <NumericControl
        label="Scale"
        value={0.5}
        max={1}
        step={0.05}
        onChange={vi.fn()}
      />,
    )
    expect(slider.getAttribute('min')).toBe('0')
    expect(slider.getAttribute('max')).toBe('1')
  })

  it('supports natural draft editing without emitting empty or NaN values', () => {
    const onChange = vi.fn()
    render(<NumericControl label="Scale" value={0} onChange={onChange} />)
    const field = screen.getByLabelText('Scale') as HTMLInputElement

    fireEvent.change(field, { target: { value: '' } })
    expect(field.value).toBe('')
    fireEvent.change(field, { target: { value: '-' } })
    expect(field.value).toBe('-')
    fireEvent.change(field, { target: { value: 'abc' } })
    expect(field.value).toBe('abc')
    expect(onChange).not.toHaveBeenCalled()

    fireEvent.change(field, { target: { value: '0.5' } })
    expect(field.value).toBe('0.5')
    expect(onChange).toHaveBeenCalledWith(0.5)
  })

  it('reverts invalid drafts to the last valid value and normalizes valid drafts on blur', () => {
    const onChange = vi.fn()
    render(<NumericControl label="Scale" value={8} onChange={onChange} />)
    const field = screen.getByLabelText('Scale') as HTMLInputElement

    fireEvent.change(field, { target: { value: '' } })
    fireEvent.blur(field)
    expect(field.value).toBe('8')

    fireEvent.change(field, { target: { value: 'not-a-number' } })
    fireEvent.blur(field)
    expect(field.value).toBe('8')

    fireEvent.change(field, { target: { value: '12.0' } })
    expect(onChange).toHaveBeenCalledWith(12)
    fireEvent.blur(field)
    expect(field.value).toBe('12')

    fireEvent.change(field, { target: { value: '' } })
    fireEvent.blur(field)
    expect(field.value).toBe('12')
  })

  it('disables both controls when requested', () => {
    const onChange = vi.fn()
    render(
      <NumericControl
        label="JPG quality"
        value={0.9}
        min={0}
        max={1}
        step={0.05}
        disabled
        onChange={onChange}
      />,
    )
    expect(screen.getByLabelText('JPG quality')).toHaveProperty('disabled', true)
    expect(screen.getByRole('slider', { name: 'JPG quality slider' })).toHaveProperty(
      'disabled',
      true,
    )
  })
})

describe('NumericControl styling', () => {
  it('uses Exo theme tokens and hides native number stepper affordances', () => {
    const css = readFileSync(join(process.cwd(), 'src', 'styles.css'), 'utf8')
    const controlRule = /\.numeric-control\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    const sliderRule = /\.numeric-control-slider\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    const fieldRule = /\.numeric-control-field\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(controlRule).toContain('display: flex')
    expect(sliderRule).toContain('var(--exo-accent)')
    expect(sliderRule).toContain('var(--exo-input-bg)')
    expect(sliderRule).toContain('var(--exo-input-border)')
    expect(fieldRule).toContain('var(--exo-input-fg)')
    expect(fieldRule).toContain('var(--exo-input-bg)')
    expect(fieldRule).toContain('var(--exo-input-border)')
    expect(css).toMatch(/\.numeric-control[^{]*::-webkit-inner-spin-button/)
    expect(css).toMatch(/appearance:\s*textfield/)
  })
})
