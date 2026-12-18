import { useEffect, useRef, useState } from 'react'

const DEFAULT_NUMERIC_STEP = 1
const FALLBACK_SPAN_STEPS = 10

export interface NumericRange {
  min: number
  max: number
  step: number
}

export interface NumericRangeOptions {
  min?: number
  max?: number
  step?: number
  defaultValue?: number
}

function isFiniteNumber(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

export function resolveNumericRange({
  min,
  max,
  step,
  defaultValue,
}: NumericRangeOptions): NumericRange {
  const resolvedStep = isFiniteNumber(step) && step > 0 ? step : DEFAULT_NUMERIC_STEP
  const fallbackSpan = resolvedStep * FALLBACK_SPAN_STEPS
  let resolvedMin = isFiniteNumber(min) ? min : undefined
  let resolvedMax = isFiniteNumber(max) ? max : undefined

  if (resolvedMin === undefined && resolvedMax === undefined) {
    const anchor = isFiniteNumber(defaultValue) ? defaultValue : 0
    if (anchor >= 0) {
      resolvedMin = 0
      resolvedMax = Math.max(anchor, fallbackSpan)
    } else {
      resolvedMin = Math.min(anchor, -fallbackSpan)
      resolvedMax = 0
    }
  } else if (resolvedMax === undefined) {
    const lower = resolvedMin as number
    if (lower >= 0) {
      const anchor =
        isFiniteNumber(defaultValue) && defaultValue > lower ? defaultValue : lower
      resolvedMax = Math.max(lower + fallbackSpan, anchor)
    } else {
      resolvedMax = isFiniteNumber(defaultValue) && defaultValue > 0 ? defaultValue : 0
    }
  } else if (resolvedMin === undefined) {
    const upper = resolvedMax as number
    if (upper > 0) {
      resolvedMin =
        isFiniteNumber(defaultValue) && defaultValue < 0 ? Math.min(0, defaultValue) : 0
    } else {
      const anchor = isFiniteNumber(defaultValue) ? defaultValue : 0
      resolvedMin = Math.min(
        anchor,
        upper - Math.max(Math.abs(upper), fallbackSpan),
      )
    }
  }

  const finalMin = resolvedMin ?? 0
  const finalMax =
    resolvedMax === undefined || resolvedMax <= finalMin
      ? finalMin + resolvedStep
      : resolvedMax
  return { min: finalMin, max: finalMax, step: resolvedStep }
}

export function parseFiniteNumber(text: string): number | null {
  const trimmed = text.trim()
  if (trimmed === '') return null
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(trimmed)) return null
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) ? parsed : null
}

function formatNumericValue(value: number): string {
  return Number.isFinite(value) ? String(value) : ''
}

function clampToRange(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, value))
}

export interface NumericControlProps {
  value: number
  onChange: (value: number) => void
  label: string
  sliderLabel?: string
  min?: number
  max?: number
  step?: number
  defaultValue?: number
  disabled?: boolean
}

export function NumericControl({
  value,
  onChange,
  label,
  sliderLabel,
  min,
  max,
  step,
  defaultValue,
  disabled = false,
}: NumericControlProps) {
  const range = resolveNumericRange({ min, max, step, defaultValue })
  const safeValue = Number.isFinite(value) ? value : range.min
  const [draft, setDraft] = useState(() => formatNumericValue(safeValue))
  const lastValidRef = useRef(safeValue)

  useEffect(() => {
    if (!Number.isFinite(value)) return
    if (value !== lastValidRef.current) {
      lastValidRef.current = value
      setDraft(formatNumericValue(value))
    }
  }, [value])

  const handleSliderChange = (next: number) => {
    if (!Number.isFinite(next)) return
    lastValidRef.current = next
    setDraft(formatNumericValue(next))
    onChange(next)
  }

  const handleFieldChange = (next: string) => {
    setDraft(next)
    const parsed = parseFiniteNumber(next)
    if (parsed === null) return
    lastValidRef.current = parsed
    onChange(parsed)
  }

  const handleFieldBlur = () => {
    const parsed = parseFiniteNumber(draft)
    if (parsed === null) {
      setDraft(formatNumericValue(lastValidRef.current))
      return
    }
    lastValidRef.current = parsed
    setDraft(formatNumericValue(parsed))
  }

  return (
    <div className="numeric-control">
      <input
        className="numeric-control-slider"
        type="range"
        min={range.min}
        max={range.max}
        step={range.step}
        value={clampToRange(safeValue, range.min, range.max)}
        aria-label={sliderLabel ?? `${label} slider`}
        disabled={disabled}
        onChange={(event) => handleSliderChange(Number(event.target.value))}
      />
      <input
        className="numeric-control-field"
        type="text"
        inputMode="decimal"
        value={draft}
        aria-label={label}
        disabled={disabled}
        onChange={(event) => handleFieldChange(event.target.value)}
        onBlur={handleFieldBlur}
      />
    </div>
  )
}
