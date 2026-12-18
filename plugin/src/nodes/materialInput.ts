import type {
  NodeRegistration,
  ParamValues,
  WorkspaceTextReader,
} from '../framework/nodeContract'
import { errorMessageOf, joinWorkspacePath } from '../framework/nodeUtils'
import { registerNode } from '../framework/nodeRegistry'
import {
  isMaterialOutputPort,
  parseMaterialMetadataText,
  resolveMaterialBundle,
  resolveMaterialOutput,
  type MaterialMetadata,
} from './materialMetadata'
import { pickMaterialFolder } from './materialPicker'

async function readMaterialMetadata(
  nodeId: string,
  params: ParamValues,
  workspace: WorkspaceTextReader | null,
): Promise<{ folder: string; metadata: MaterialMetadata }> {
  if (!workspace) throw new Error('Workspace reader is unavailable for Material Input nodes.')
  const folder = typeof params.folder === 'string' ? params.folder.trim() : ''
  if (!folder) {
    throw new Error(`Material Input node "${nodeId}" has an empty material folder path.`)
  }
  const metadataPath = joinWorkspacePath(folder, 'metadata.json')
  let text: string
  try {
    text = (await workspace.readText(metadataPath)).text
  } catch (error) {
    throw new Error(`Could not read "${metadataPath}": ${errorMessageOf(error)}`, { cause: error })
  }
  const parsed = parseMaterialMetadataText(text)
  if (!parsed.ok) {
    throw new Error(`Material Input node "${nodeId}": ${parsed.error}`)
  }
  return { folder, metadata: parsed.metadata }
}

const registration: NodeRegistration = {
  definition: {
    type: 'material',
    label: 'Material Input',
    category: 'input',
    description: 'Material folder with metadata and map images.',
    inputs: [],
    outputs: [
      { id: 'diffuse', label: 'Diffuse', kind: 'color' },
      { id: 'normal', label: 'Normal', kind: 'normal' },
      { id: 'roughness', label: 'Roughness', kind: 'gray' },
      { id: 'metalness', label: 'Metalness', kind: 'gray' },
      { id: 'ao', label: 'AO', kind: 'gray' },
      { id: 'height', label: 'Height', kind: 'gray' },
      { id: 'material', label: 'Material', kind: 'material' },
    ],
    params: [
      {
        key: 'folder',
        label: 'Material folder',
        type: 'string',
        defaultValue: '',
        action: { id: 'folder', label: 'Pick material…' },
      },
    ],
  },
  source: async ({ nodeId, portId, params, workspace }) => {
    if (!isMaterialOutputPort(portId)) {
      throw new Error(`Material Input node "${nodeId}" has an unknown output port "${portId}".`)
    }
    const { folder, metadata } = await readMaterialMetadata(nodeId, params, workspace)
    const resolved = resolveMaterialOutput(metadata, folder, portId)
    if (!resolved.ok) {
      throw new Error(`Material Input node "${nodeId}": ${resolved.error}`)
    }
    return resolved.source
  },
  materialSource: async ({ nodeId, portId, params, workspace }) => {
    if (portId !== 'material') {
      throw new Error(`Material Input node "${nodeId}" has an unknown material output port "${portId}".`)
    }
    const { folder, metadata } = await readMaterialMetadata(nodeId, params, workspace)
    const resolved = resolveMaterialBundle(metadata, folder)
    if (!resolved.ok) {
      throw new Error(`Material Input node "${nodeId}": ${resolved.error}`)
    }
    return resolved.bundle
  },
  paramActions: {
    folder: async ({ services }) => {
      const result = await pickMaterialFolder(
        services.requestFiles,
        (path) => services.readText(path),
      )
      if (result.status === 'selected') {
        return { status: 'selected', patch: { folder: result.folder } }
      }
      if (result.status === 'cancelled') return { status: 'cancelled' }
      return { status: 'error', error: result.error }
    },
  },
}

registerNode(registration)
