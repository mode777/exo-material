import type { NodeRegistration } from '../framework/nodeContract'
import { registerNode } from '../framework/nodeRegistry'

const registration: NodeRegistration = {
  definition: {
    type: 'image',
    label: 'Image Input',
    category: 'input',
    description: 'Image file from the workspace.',
    inputs: [],
    outputs: [{ id: 'out', label: 'Image', kind: 'color' }],
    params: [{ key: 'path', label: 'Image path', type: 'string', defaultValue: '' }],
  },
  source: ({ nodeId, params }) => {
    const path = typeof params.path === 'string' ? params.path.trim() : ''
    if (!path) throw new Error(`Image Input node "${nodeId}" has an empty image path.`)
    return { path }
  },
}

registerNode(registration)
