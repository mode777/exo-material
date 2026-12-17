import { useEffect, useRef, useState } from 'react'
import type { PbrMap } from '../graph/catalog'
import type { MaterialProject } from '../graph/types'
import { PREVIEW_SIZE, getPreviewMapOutputs } from '../webgpu/graphPlan'
import { WebGpuPreviewRenderer } from '../webgpu/previewRenderer'
import type { PreviewWorkspaceReader } from '../webgpu/workspaceSources'

type PreviewStatus = 'initializing' | 'idle' | 'rendering' | 'ready' | 'error'

export function MapPreviewPanel({
  project,
  workspace,
}: {
  project: MaterialProject
  workspace: PreviewWorkspaceReader
}) {
  const options = getPreviewMapOutputs(project)
  const [selectedMap, setSelectedMap] = useState<PbrMap | null>(null)
  const activeMap = options.some((option) => option.map === selectedMap)
    ? selectedMap
    : (options[0]?.map ?? null)
  const [status, setStatus] = useState<PreviewStatus>('initializing')
  const [error, setError] = useState<string | null>(null)
  const [rendererReady, setRendererReady] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rendererRef = useRef<WebGpuPreviewRenderer | null>(null)
  const renderToken = useRef(0)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let cancelled = false
    setStatus('initializing')
    setError(null)
    void WebGpuPreviewRenderer.create(canvas)
      .then((created) => {
        if (cancelled) {
          created.dispose()
          return
        }
        rendererRef.current = created
        setRendererReady(true)
        setStatus('idle')
      })
      .catch((creationError: unknown) => {
        if (cancelled) return
        setStatus('error')
        setError(
          creationError instanceof Error ? creationError.message : String(creationError),
        )
      })
    return () => {
      cancelled = true
      renderToken.current += 1
      rendererRef.current?.dispose()
      rendererRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!rendererReady) return
    const renderer = rendererRef.current
    if (!renderer) return
    if (!activeMap) {
      setStatus('idle')
      setError(null)
      return
    }
    const token = ++renderToken.current
    setStatus('rendering')
    setError(null)
    void renderer
      .renderProject(project, activeMap, workspace)
      .then((result) => {
        if (token !== renderToken.current) return
        if (result.ok) {
          setStatus('ready')
          setError(null)
        } else {
          setStatus('error')
          setError(result.error)
        }
      })
      .catch((renderError: unknown) => {
        if (token !== renderToken.current) return
        setStatus('error')
        setError(renderError instanceof Error ? renderError.message : String(renderError))
      })
  }, [project, activeMap, rendererReady, workspace])

  return (
    <section className="map-preview-panel" aria-label="Map preview">
      <h2>Map preview</h2>
      {options.length > 0 ? (
        <label className="field-row">
          <span>Map</span>
          <select
            aria-label="Preview map"
            value={activeMap ?? ''}
            onChange={(event) => setSelectedMap(event.target.value as PbrMap)}
          >
            {options.map((option) => (
              <option key={option.map} value={option.map}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <p className="hint">Connect a Material Output map to preview a map.</p>
      )}
      <canvas
        ref={canvasRef}
        className="preview-canvas"
        width={PREVIEW_SIZE}
        height={PREVIEW_SIZE}
        aria-label="Selected map preview"
      />
      {status === 'initializing' ? <p className="hint">Initializing WebGPU preview…</p> : null}
      {status === 'rendering' ? <p className="hint">Rendering preview…</p> : null}
      {status === 'error' && error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : null}
    </section>
  )
}
