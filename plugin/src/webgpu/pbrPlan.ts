import { validateProject } from '../graph/validate'
import type { MaterialProject } from '../graph/types'
import {
  PREVIEW_SIZE,
  buildPreviewPlan,
  getPreviewMapOutputs,
  textureKey,
  type PreviewStep,
} from './graphPlan'

export const SPHERE_MAPS = ['baseColor', 'normal', 'roughness', 'metalness', 'ao'] as const
export type SphereMap = (typeof SPHERE_MAPS)[number]

export interface SpherePlan {
  maps: Partial<Record<SphereMap, string>>
  steps: PreviewStep[]
  resolution: number
}

export type SpherePlanResult = { ok: true; plan: SpherePlan } | { ok: false; error: string }

function isSphereMap(value: string): value is SphereMap {
  return (SPHERE_MAPS as readonly string[]).includes(value)
}

export function buildSpherePlan(
  project: MaterialProject,
  resolution = PREVIEW_SIZE,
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
