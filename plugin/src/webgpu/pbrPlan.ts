import { EXPORT_RESOLUTION_PIXELS } from '../export/exportPaths'
import {
  findOutputNode,
  getOutputNodeDefinition,
  getOutputNodeDefinitionForProject,
  getOutputSlots,
} from '../framework/outputNode'
import { resolveOutputSlotProduction } from '../framework/materialChannels'
import { validateProject } from '../graph/validate'
import type { ExportResolution, MaterialProject, PbrChannel } from '../graph/types'
import {
  buildPreviewPlan,
  stepTextureKey,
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
      error: `PBR sphere preview requires a WebGPU device that supports at least ${MIN_SPHERE_PREVIEW_SIZE}x${MIN_SPHERE_PREVIEW_SIZE} textures, but this device supports ${Number.isFinite(maxTextureDimension2D) ? `${maxTextureDimension2D}x${maxTextureDimension2D}` : 'an unknown size'}. Exo Material does not lower the sphere map resolution or move map generation off WebGPU.`,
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

function isSphereChannel(channel: PbrChannel | undefined): channel is SphereMap {
  return Boolean(channel && (SPHERE_MAPS as readonly string[]).includes(channel))
}

export function buildSpherePlan(
  project: MaterialProject,
  resolution = EXPORT_RESOLUTION_PIXELS[project.exportSettings.resolution],
): SpherePlanResult {
  const errors = validateProject(project).filter((issue) => issue.severity === 'error')
  if (errors.length > 0) {
    return { ok: false, error: `Graph validation failed: ${errors[0].message}` }
  }

  const outputNode = findOutputNode(project)
  if (!outputNode) {
    const outputDefinition = getOutputNodeDefinition()
    return {
      ok: false,
      error: outputDefinition
        ? `Graph has no ${outputDefinition.label} node for the PBR sphere preview.`
        : 'Graph has no output node for the PBR sphere preview.',
    }
  }
  const outputDefinition = getOutputNodeDefinitionForProject(project)
  const slots = getOutputSlots(outputDefinition).filter((port) => {
    if (!isSphereChannel(port.pbrChannel)) return false
    const production = resolveOutputSlotProduction(project, outputNode, port)
    if (production.status === 'direct') return true
    if (production.status === 'material-connection') {
      if (production.resolution.status !== 'missing') return true
      return !port.optional
    }
    return false
  })
  if (slots.length === 0) {
    return {
      ok: false,
      error:
        'PBR sphere preview requires at least one Base Color, Normal, Roughness, Metalness or AO map output.',
    }
  }

  const maps: Partial<Record<SphereMap, string>> = {}
  const steps: PreviewStep[] = []
  const seen = new Set<string>()

  for (const slot of slots) {
    const role = slot.pbrChannel as SphereMap
    const result = buildPreviewPlan(project, slot.id, resolution)
    if (!result.ok) return { ok: false, error: result.error }
    if (!result.plan.outputTextureKey) continue
    maps[role] = result.plan.outputTextureKey
    for (const step of result.plan.steps) {
      const key = stepTextureKey(step)
      if (seen.has(key)) continue
      seen.add(key)
      steps.push(step)
    }
  }

  return { ok: true, plan: { maps, steps, resolution } }
}
