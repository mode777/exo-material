import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import type { MaterialProject } from '../graph/types'
import { SpherePreviewRenderer } from '../sphere/SpherePreviewRenderer'
import type { SphereMapImages } from '../sphere/types'
import { PREVIEW_SIZE } from '../webgpu/graphPlan'
import { applyOrbitDrag, DEFAULT_SPHERE_ORBIT, type SphereOrbit } from '../webgpu/pbrOrbit'
import { SphereMapRenderer } from '../webgpu/sphereMapRenderer'
import type { PreviewWorkspaceReader } from '../webgpu/workspaceSources'

type MapStatus = 'initializing' | 'rendering' | 'ready' | 'error'
type DisplayStatus = 'initializing' | 'ready' | 'error'

interface OrbitDragState {
  pointerId: number
  lastX: number
  lastY: number
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export function PbrSpherePanel({
  project,
  workspace,
}: {
  project: MaterialProject
  workspace: PreviewWorkspaceReader
}) {
  const [mapStatus, setMapStatus] = useState<MapStatus>('initializing')
  const [mapError, setMapError] = useState<string | null>(null)
  const [displayStatus, setDisplayStatus] = useState<DisplayStatus>('initializing')
  const [displayError, setDisplayError] = useState<string | null>(null)
  const [mapRendererReady, setMapRendererReady] = useState(false)
  const [displayReady, setDisplayReady] = useState(false)
  const [orbit, setOrbit] = useState<SphereOrbit>(DEFAULT_SPHERE_ORBIT)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const mapRendererRef = useRef<SphereMapRenderer | null>(null)
  const displayRendererRef = useRef<SpherePreviewRenderer | null>(null)
  const latestMapsRef = useRef<SphereMapImages | null>(null)
  const orbitRef = useRef<SphereOrbit>(DEFAULT_SPHERE_ORBIT)
  const mapToken = useRef(0)
  const orbitDrag = useRef<OrbitDragState | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    let cancelled = false
    setDisplayStatus('initializing')
    setDisplayError(null)
    void SpherePreviewRenderer.create(canvas)
      .then((created) => {
        if (cancelled) {
          created.dispose()
          return
        }
        displayRendererRef.current = created
        if (latestMapsRef.current) created.setMaps(latestMapsRef.current)
        created.setOrbit(orbitRef.current)
        setDisplayReady(true)
        setDisplayStatus('ready')
      })
      .catch((creationError: unknown) => {
        if (cancelled) return
        setDisplayStatus('error')
        setDisplayError(messageOf(creationError))
      })
    return () => {
      cancelled = true
      displayRendererRef.current?.dispose()
      displayRendererRef.current = null
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    setMapStatus('initializing')
    setMapError(null)
    void SphereMapRenderer.create()
      .then((created) => {
        if (cancelled) {
          created.dispose()
          return
        }
        mapRendererRef.current = created
        setMapRendererReady(true)
      })
      .catch((creationError: unknown) => {
        if (cancelled) return
        setMapStatus('error')
        setMapError(messageOf(creationError))
      })
    return () => {
      cancelled = true
      mapToken.current += 1
      mapRendererRef.current?.dispose()
      mapRendererRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!mapRendererReady) return
    const renderer = mapRendererRef.current
    if (!renderer) return
    const token = ++mapToken.current
    setMapStatus('rendering')
    setMapError(null)
    void renderer
      .renderSphereMaps(project, workspace, orbitRef.current)
      .then((result) => {
        if (token !== mapToken.current) return
        if (!result.ok) {
          setMapStatus('error')
          setMapError(result.error)
          return
        }
        latestMapsRef.current = result.maps
        const display = displayRendererRef.current
        if (display) {
          display.setMaps(result.maps)
          display.render()
        }
        setMapStatus('ready')
        setMapError(null)
      })
      .catch((renderError: unknown) => {
        if (token !== mapToken.current) return
        setMapStatus('error')
        setMapError(messageOf(renderError))
      })
  }, [project, workspace, mapRendererReady])

  useEffect(() => {
    orbitRef.current = orbit
    if (!displayReady) return
    const display = displayRendererRef.current
    if (!display) return
    display.setOrbit(orbit)
    display.render()
  }, [orbit, displayReady])

  const handlePointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (event.isPrimary === false || event.button !== 0) return
    const canvas = event.currentTarget
    try {
      canvas.setPointerCapture?.(event.pointerId)
    } catch {
      // Pointer capture may be unavailable in older engines or tests.
    }
    orbitDrag.current = {
      pointerId: event.pointerId,
      lastX: event.clientX,
      lastY: event.clientY,
    }
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = orbitDrag.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const deltaX = event.clientX - drag.lastX
    const deltaY = event.clientY - drag.lastY
    drag.lastX = event.clientX
    drag.lastY = event.clientY
    setOrbit((current) => applyOrbitDrag(current, deltaX, deltaY))
  }

  const stopOrbit = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = orbitDrag.current
    if (!drag || drag.pointerId !== event.pointerId) return
    orbitDrag.current = null
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId)
    } catch {
      // Ignore capture release failures after pointer cancellation.
    }
  }

  const initializing = displayStatus === 'initializing' || mapStatus === 'initializing'

  return (
    <section className="pbr-sphere-panel" aria-label="PBR sphere preview">
      <h2>PBR sphere</h2>
      <canvas
        ref={canvasRef}
        className="preview-canvas"
        width={PREVIEW_SIZE}
        height={PREVIEW_SIZE}
        aria-label="PBR sphere preview canvas"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={stopOrbit}
        onPointerCancel={stopOrbit}
      />
      {initializing ? <p className="hint">Initializing PBR sphere preview…</p> : null}
      {mapStatus === 'rendering' ? <p className="hint">Rendering PBR sphere…</p> : null}
      {mapError ? (
        <p role="alert" className="error">
          {mapError}
        </p>
      ) : null}
      {displayError ? (
        <p role="alert" className="error">
          {displayError}
        </p>
      ) : null}
    </section>
  )
}
