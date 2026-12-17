import type { PbrMap } from '../graph/catalog'

/** RGBA pixels returned by WebGPU sphere map generation for display. */
export interface SphereMapPixels {
  width: number
  height: number
  pixels: Uint8ClampedArray
}

/** PBR maps ready for the three.js sphere display layer. */
export type SphereMapImages = Partial<Record<PbrMap, SphereMapPixels>>
