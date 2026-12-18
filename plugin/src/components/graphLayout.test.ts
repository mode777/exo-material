import { describe, expect, it } from 'vitest'
import { getNodeDefinition } from '../graph/catalog'
import {
  MAX_ZOOM,
  MIN_ZOOM,
  NODE_HEADER_HEIGHT,
  NODE_PREVIEW_HEIGHT,
  NODE_PREVIEW_SIZE,
  NODE_WIDTH,
  PORT_ROW_HEIGHT,
  ZOOM_STEP,
  clampZoom,
  collapsedAnchorY,
  hasNodePreview,
  normalizeWheelDelta,
  portAnchorY,
  portCenterY,
  resetViewport,
  screenDeltaToGraphDelta,
  screenToGraph,
  wheelZoomFactor,
  zoomViewportAroundAnchor,
} from './graphLayout'

describe('node preview layout helpers', () => {
  it('exposes 128px preview sizing and a full-width preview height', () => {
    expect(NODE_PREVIEW_SIZE).toBe(128)
    expect(NODE_PREVIEW_HEIGHT).toBe(NODE_WIDTH)
    expect(NODE_PREVIEW_HEIGHT).toBeGreaterThan(0)
  })

  it('shifts port anchors down by the preview height and preserves defaults at zero', () => {
    const base = portCenterY(2)
    expect(portCenterY(2, 0)).toBe(base)
    expect(portCenterY(2, NODE_PREVIEW_HEIGHT)).toBe(base + NODE_PREVIEW_HEIGHT)
    expect(portCenterY(3, NODE_PREVIEW_HEIGHT) - portCenterY(2, NODE_PREVIEW_HEIGHT)).toBe(
      PORT_ROW_HEIGHT,
    )
  })

  it('anchors collapsed ports at the header center regardless of preview height or port index', () => {
    const collapsedY = NODE_HEADER_HEIGHT / 2
    expect(collapsedAnchorY()).toBe(collapsedY)
    expect(portAnchorY(0, 0, true)).toBe(collapsedY)
    expect(portAnchorY(1, NODE_PREVIEW_HEIGHT, true)).toBe(collapsedY)
    expect(portAnchorY(5, 320, true)).toBe(collapsedY)
  })

  it('uses expanded port positions when a node is not collapsed', () => {
    expect(portAnchorY(2, 0, false)).toBe(portCenterY(2, 0))
    expect(portAnchorY(2, NODE_PREVIEW_HEIGHT)).toBe(portCenterY(2, NODE_PREVIEW_HEIGHT))
  })

  it('reports preview capability from node definitions', () => {
    const noise = getNodeDefinition('noise')
    const output = getNodeDefinition('material-output')
    if (!noise || !output) throw new Error('Missing definitions')
    expect(hasNodePreview(noise)).toBe(true)
    expect(hasNodePreview(output)).toBe(false)
  })
})

describe('graph viewport helpers', () => {
  it('exposes the 25% to 400% zoom bounds and toolbar step', () => {
    expect(MIN_ZOOM).toBe(0.25)
    expect(MAX_ZOOM).toBe(4)
    expect(ZOOM_STEP).toBeGreaterThan(1)
  })

  it('clamps zoom to the supported range', () => {
    expect(clampZoom(0.1)).toBe(MIN_ZOOM)
    expect(clampZoom(10)).toBe(MAX_ZOOM)
    expect(clampZoom(1.5)).toBe(1.5)
  })

  it('resets the view to the default origin at 100%', () => {
    const view = resetViewport()
    expect(view).toEqual({ x: 0, y: 0, zoom: 1 })
    expect(resetViewport()).not.toBe(view)
  })

  it('converts screen points to graph coordinates', () => {
    expect(screenToGraph({ x: 50, y: 25, zoom: 2 }, { x: 250, y: 125 })).toEqual({
      x: 100,
      y: 50,
    })
  })

  it('converts screen drag deltas to graph deltas at any zoom', () => {
    expect(screenDeltaToGraphDelta({ x: 30, y: -30, zoom: 2 }, { x: 20, y: -10 })).toEqual({
      x: 10,
      y: -5,
    })
    expect(screenDeltaToGraphDelta({ x: 0, y: 0, zoom: 0.5 }, { x: 20, y: 10 })).toEqual({
      x: 40,
      y: 20,
    })
  })

  it('zooms around an anchor while keeping the graph point under it fixed', () => {
    const viewport = { x: 30, y: -20, zoom: 1.5 }
    const anchor = { x: 200, y: 100 }
    const before = screenToGraph(viewport, anchor)

    const zoomedIn = zoomViewportAroundAnchor(viewport, 2.5, anchor)
    expect(zoomedIn.zoom).toBe(2.5)
    expect(screenToGraph(zoomedIn, anchor).x).toBeCloseTo(before.x)
    expect(screenToGraph(zoomedIn, anchor).y).toBeCloseTo(before.y)

    const zoomedOut = zoomViewportAroundAnchor(viewport, 0.5, anchor)
    expect(zoomedOut.zoom).toBe(0.5)
    expect(screenToGraph(zoomedOut, anchor).x).toBeCloseTo(before.x)
    expect(screenToGraph(zoomedOut, anchor).y).toBeCloseTo(before.y)
  })

  it('clamps zoom-around-anchor results at both limits without inverting', () => {
    const anchor = { x: 100, y: 80 }
    const base = { x: 0, y: 0, zoom: 1 }

    const maxed = zoomViewportAroundAnchor(base, 100, anchor)
    expect(maxed.zoom).toBe(MAX_ZOOM)
    expect(screenToGraph(maxed, anchor).x).toBeCloseTo(100)
    expect(screenToGraph(maxed, anchor).y).toBeCloseTo(80)

    const minned = zoomViewportAroundAnchor(base, -5, anchor)
    expect(minned.zoom).toBe(MIN_ZOOM)
    expect(screenToGraph(minned, anchor).x).toBeCloseTo(100)
    expect(screenToGraph(minned, anchor).y).toBeCloseTo(80)
  })

  it('normalizes wheel deltas by delta mode', () => {
    expect(normalizeWheelDelta(40, 0)).toBe(40)
    expect(normalizeWheelDelta(2, 1)).toBe(32)
    expect(normalizeWheelDelta(1, 2)).toBe(120)
  })

  it('maps wheel direction to zoom factors', () => {
    expect(wheelZoomFactor(0)).toBe(1)
    expect(wheelZoomFactor(-100)).toBeGreaterThan(1)
    expect(wheelZoomFactor(100)).toBeLessThan(1)
    expect(Number.isFinite(wheelZoomFactor(-100000))).toBe(true)
    expect(Number.isFinite(wheelZoomFactor(100000))).toBe(true)
  })
})
