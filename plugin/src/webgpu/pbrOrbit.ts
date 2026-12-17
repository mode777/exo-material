export interface SphereOrbit {
  yaw: number
  pitch: number
}

export const ORBIT_SENSITIVITY = 0.01
export const MAX_ORBIT_PITCH = Math.PI * 0.45

export function clampOrbitPitch(pitch: number): number {
  if (!Number.isFinite(pitch)) return 0
  return Math.max(-MAX_ORBIT_PITCH, Math.min(MAX_ORBIT_PITCH, pitch))
}

export function applyOrbitDrag(
  current: SphereOrbit,
  deltaX: number,
  deltaY: number,
  sensitivity = ORBIT_SENSITIVITY,
): SphereOrbit {
  const dx = Number.isFinite(deltaX) ? deltaX : 0
  const dy = Number.isFinite(deltaY) ? deltaY : 0
  return {
    yaw: current.yaw + dx * sensitivity,
    pitch: clampOrbitPitch(current.pitch + dy * sensitivity),
  }
}

export const DEFAULT_SPHERE_ORBIT: SphereOrbit = { yaw: 0, pitch: 0 }
