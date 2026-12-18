import { getNodeDefinition, getNodeRegistration } from '../framework/nodeRegistry'
import { findOutputSlotByChannel } from '../framework/outputNode'
import type { MaterialSourceMap, ResolvedImageSource } from '../framework/nodeContract'
import type { PreviewStep } from './graphPlan'
import type { PreviewWorkspaceReader } from './workspaceSources'

export type MaterialSourceCache = Map<string, Promise<MaterialSourceMap>>

export type StepImageSourceResolution =
  | { status: 'source'; source: ResolvedImageSource }
  | { status: 'missing'; message: string }
  | { status: 'none' }

export async function resolveStepImageSource(
  step: PreviewStep,
  workspace: PreviewWorkspaceReader | null,
  cache: MaterialSourceCache,
): Promise<StepImageSourceResolution> {
  const registration = getNodeRegistration(step.nodeType)
  if (step.materialChannel) {
    const definition = getNodeDefinition(step.nodeType)
    const label = definition?.label ?? step.nodeType
    if (!registration?.materialSource) {
      return {
        status: 'missing',
        message: `Node "${step.nodeId}" (${label}) does not provide material channel "${step.materialChannel}".`,
      }
    }
    const cacheKey = `${step.nodeId}:${step.portId}`
    let pending = cache.get(cacheKey)
    if (!pending) {
      pending = Promise.resolve(
        registration.materialSource({
          nodeId: step.nodeId,
          portId: step.portId,
          params: step.params,
          workspace,
        }),
      )
      cache.set(cacheKey, pending)
    }
    const bundle = await pending
    const source = bundle[step.materialChannel]
    if (!source) {
      const channelLabel =
        findOutputSlotByChannel(step.materialChannel)?.label ?? step.materialChannel
      return {
        status: 'missing',
        message: `Node "${step.nodeId}" (${label}) does not provide a ${channelLabel} map for material channel "${step.materialChannel}".`,
      }
    }
    return { status: 'source', source }
  }

  if (!registration?.source) return { status: 'none' }
  const source = await registration.source({
    nodeId: step.nodeId,
    portId: step.portId,
    params: step.params,
    workspace,
  })
  return { status: 'source', source }
}
