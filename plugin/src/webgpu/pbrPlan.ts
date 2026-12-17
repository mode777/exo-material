import { EXPORT_RESOLUTION_PIXELS } from '../export/exportPaths'
import { validateProject } from '../graph/validate'
import type { ExportResolution, MaterialProject } from '../graph/types'
import {
  buildPreviewPlan,
  getPreviewMapOutputs,
  textureKey,
  type PreviewStep,
} from './graphPlan'

export const SPHERE_MAPS = ['baseColor', 'normal', 'roughness', 'metalness', 'ao'] as const
export type SphereMap = (typeof SPHERE_MAPS)[number]

export const MIN_SPHERE_PREVIEW_SIZE = EXPORT_RESOLUTION_PIXELS['1k']

export interface SpherePlan {
  maps: Partial<Record<SphereMap, string>>
  steps: PreviewStep[]
  resolution: number
}

export type SpherePlanResult = { ok: true; plan: SpherePlan } | { ok: false; error: string }

export type SpherePreviewResolutionResult =
  | { ok: true; resolution: number; requested: number; fallback: boolean }
  | { ok: false; error: string }

export function resolveSpherePreviewResolution(
  exportResolution: ExportResolution,
  maxTextureDimension2D: number,
): SpherePreviewResolutionResult {
  const requested = EXPORT_RESOLUTION_PIXELS[exportResolution]
  if (!Number.isFinite(maxTextureDimension2D) || maxTextureDimension2D < MIN_SPHERE_PREVIEW_SIZE) {
    return {
      ok: false,
      error: `PBR sphere preview requires a WebGPU device that supports at least ${MIN_SPHERE_PREVIEW_SIZE}x${MIN_SPHERE_PREVIEW_SIZE} textures, but this device supports ${Number.isFinite(maxTextureDimension2D) ? `${maxTextureDimension2D}x${maxTextureDimension2D}` : 'an unknown size'}. Exo Material does not fall back to WebGL or a smaller preview target.`,
    }
  }
  if (requested <= maxTextureDimension2D) {
    return { ok: true, resolution: requested, requested, fallback: false }
  }
  return {
    ok: true,
    resolution: MIN_SPHERE_PREVIEW_SIZE,
    requested,
    fallback: true,
  }
}

function isSphereMap(value: string): value is SphereMap {
  return (SPHERE_MAPS as readonly string[]).includes(value)
}

export function buildSpherePlan(
  project: MaterialProject,
  resolution = EXPORT_RESOLUTION_PIXELS[project.exportSettings.resolution],
): SpherePlanResult {
  const errors = validateProject(project).filter((issue) => issue.severity === 'error')
  if (errors.length > 0) {
    return { ok: false, error: `Graph validation failed: ${errors[0].message}` }
  }

  const options = getPreviewMapOutputs(project)
  if (options.length === 0) {
    return { ok: false, error: 'Graph has no Map Output node for the PBR sphere preview.' }
  }

  const sphereOptions = options.filter((option) => isSphereMap(option.map))
  if (sphereOptions.length === 0) {
    return {
      ok: false,
      error:
        'PBR sphere preview requires at least one Base Color, Normal, Roughness, Metalness or AO map output.',
    }
  }

  const maps: Partial<Record<SphereMap, string>> = {}
  const steps: PreviewStep[] = []
  const seen = new Set<string>()

  for (const option of sphereOptions) {
    const result = buildPreviewPlan(project, option.nodeId, resolution)
    if (!result.ok) return { ok: false, error: result.error }
    if (!isSphereMap(option.map)) continue
    maps[option.map] = result.plan.outputTextureKey
    for (const step of result.plan.steps) {
      const key = textureKey(step.nodeId, step.portId)
      if (seen.has(key)) continue
      seen.add(key)
      steps.push(step)
    }
  }

  return { ok: true, plan: { maps, steps, resolution } }
}
