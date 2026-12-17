import { describe, expect, it } from 'vitest'
import {
  applyOrbitDrag,
  clampOrbitPitch,
  DEFAULT_SPHERE_ORBIT,
  MAX_ORBIT_PITCH,
} from './pbrOrbit'

describe('sphere orbit state', () => {
  it('accumulates yaw and pitch from drag deltas', () => {
    const next = applyOrbitDrag(DEFAULT_SPHERE_ORBIT, 25, -10)
    expect(next.yaw).toBeCloseTo(0.25)
    expect(next.pitch).toBeCloseTo(-0.1)
    const again = applyOrbitDrag(next, -5, 20)
    expect(again.yaw).toBeCloseTo(0.2)
    expect(again.pitch).toBeCloseTo(0.1)
  })

  it('clamps pitch to avoid flipping over the poles', () => {
    const up = applyOrbitDrag(DEFAULT_SPHERE_ORBIT, 0, 100000)
    expect(up.pitch).toBe(MAX_ORBIT_PITCH)
    const down = applyOrbitDrag(DEFAULT_SPHERE_ORBIT, 0, -100000)
    expect(down.pitch).toBe(-MAX_ORBIT_PITCH)
    expect(clampOrbitPitch(Number.NaN)).toBe(0)
  })
})
