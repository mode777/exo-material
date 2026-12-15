import { useEffect, useRef, useState } from 'react'
import { probeWebGpu, type WebGpuProbeHandle, type WebGpuProbeResult } from '../webgpu/probe'

function adapterLabel(result: WebGpuProbeResult): string | null {
  const info = result.adapterInfo
  if (!info) return null
  const parts = [info.description, info.vendor, info.architecture, info.device].filter(
    (value): value is string => Boolean(value),
  )
  return parts.length > 0 ? parts.join(' · ') : null
}

export function WebGpuProbe() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [result, setResult] = useState<WebGpuProbeResult | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let cancelled = false
    let handle: WebGpuProbeHandle | null = null
    setResult(null)

    void probeWebGpu(canvas)
      .then((next) => {
        if (cancelled) {
          next.dispose()
          return
        }
        handle = next
        setResult(next.result)
      })
      .catch((error: unknown) => {
        if (cancelled) return
        setResult({
          ok: false,
          stage: 'gpu',
          message: `${error instanceof Error ? error.message : String(error)} Exo Material requires WebGPU and does not fall back to WebGL.`,
        })
      })

    return () => {
      cancelled = true
      handle?.dispose()
    }
  }, [])

  const adapter = result ? adapterLabel(result) : null
  return (
    <section className="webgpu-probe" aria-label="WebGPU status">
      <h2>WebGPU</h2>
      {result ? (
        <p role={result.ok ? 'status' : 'alert'} className={result.ok ? 'probe-ok' : 'error'}>
          {result.message}
        </p>
      ) : (
        <p className="hint">Checking WebGPU…</p>
      )}
      {adapter ? <p className="hint">{adapter}</p> : null}
      <canvas
        ref={canvasRef}
        className="probe-canvas"
        width={320}
        height={160}
        aria-label="WebGPU clear probe canvas"
      />
    </section>
  )
}
