import { useEffect, useRef, useState } from 'react'
import type { MaterialProject } from '../graph/types'
import { PREVIEW_SIZE } from '../webgpu/graphPlan'
import { WebGpuPreviewRenderer } from '../webgpu/previewRenderer'
import type { PreviewWorkspaceReader } from '../webgpu/workspaceSources'

type SphereStatus = 'initializing' | 'rendering' | 'ready' | 'error'

export function PbrSpherePanel({
  project,
  workspace,
}: {
  project: MaterialProject
  workspace: PreviewWorkspaceReader
}) {
  const [status, setStatus] = useState<SphereStatus>('initializing')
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
        setStatus('ready')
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
    const token = ++renderToken.current
    setStatus('rendering')
    setError(null)
    void renderer
      .renderSphere(project, workspace)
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
  }, [project, workspace, rendererReady])

  return (
    <section className="pbr-sphere-panel" aria-label="PBR sphere preview">
      <h2>PBR sphere</h2>
      <canvas
        ref={canvasRef}
        className="preview-canvas"
        width={PREVIEW_SIZE}
        height={PREVIEW_SIZE}
        aria-label="PBR sphere preview canvas"
      />
      {status === 'initializing' ? <p className="hint">Initializing WebGPU sphere preview…</p> : null}
      {status === 'rendering' ? <p className="hint">Rendering PBR sphere…</p> : null}
      {status === 'error' && error ? (
        <p role="alert" className="error">
          {error}
        </p>
      ) : null}
    </section>
  )
}
