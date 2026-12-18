import { isPreviewableDefinition } from '../graph/catalog'
import type { NodeDefinition } from '../graph/types'

export const NODE_WIDTH = 230
export const NODE_HEADER_HEIGHT = 36
export const NODE_PREVIEW_SIZE = 128
export const NODE_PREVIEW_HEIGHT = NODE_WIDTH
export const PORT_TOP_OFFSET = 40
export const PORT_ROW_HEIGHT = 24

export const MIN_ZOOM = 0.25
export const MAX_ZOOM = 4
export const ZOOM_STEP = 1.25

export interface Viewport {
  x: number
  y: number
  zoom: number
}

export interface Point {
  x: number
  y: number
}

export function hasNodePreview(definition: NodeDefinition): boolean {
  return isPreviewableDefinition(definition)
}

export function portCenterY(portIndex: number, previewHeight = 0): number {
  return (
    PORT_TOP_OFFSET +
    previewHeight +
    portIndex * PORT_ROW_HEIGHT +
    PORT_ROW_HEIGHT / 2
  )
}

export function collapsedAnchorY(): number {
  return NODE_HEADER_HEIGHT / 2
}

export function portAnchorY(
  portIndex: number,
  previewHeight = 0,
  collapsed = false,
): number {
  return collapsed ? collapsedAnchorY() : portCenterY(portIndex, previewHeight)
}

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom))
}

export function resetViewport(): Viewport {
  return { x: 0, y: 0, zoom: 1 }
}

export function screenToGraph(viewport: Viewport, point: Point): Point {
  return {
    x: (point.x - viewport.x) / viewport.zoom,
    y: (point.y - viewport.y) / viewport.zoom,
  }
}

export function screenDeltaToGraphDelta(viewport: Viewport, delta: Point): Point {
  return {
    x: delta.x / viewport.zoom,
    y: delta.y / viewport.zoom,
  }
}

export function zoomViewportAroundAnchor(
  viewport: Viewport,
  nextZoom: number,
  anchor: Point,
): Viewport {
  const zoom = clampZoom(nextZoom)
  if (zoom === viewport.zoom) return viewport
  const graphAnchor = screenToGraph(viewport, anchor)
  return {
    x: anchor.x - graphAnchor.x * zoom,
    y: anchor.y - graphAnchor.y * zoom,
    zoom,
  }
}

export function normalizeWheelDelta(deltaY: number, deltaMode = 0): number {
  if (deltaMode === 1) return deltaY * 16
  if (deltaMode === 2) return deltaY * 120
  return deltaY
}

export function wheelZoomFactor(normalizedDeltaY: number): number {
  const clamped = Math.max(-240, Math.min(240, normalizedDeltaY))
  return Math.exp(-clamped * 0.0015)
}
