// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createNodeRegistry,
  getActiveNodeRegistry,
  replaceNodeRegistry,
  type NodeRegistry,
} from '../framework/nodeRegistry'
import { defaultParams, getNodeDefinition } from '../graph/catalog'
import type { GraphNode, NodeDefinition, MaterialProject } from '../graph/types'
import { NodeCard } from './NodeCard'
import { GraphEditor } from './GraphEditor'

let previous: NodeRegistry | null = null

afterEach(() => {
  cleanup()
  if (previous) replaceNodeRegistry(previous)
  previous = null
})

const ACTION_DEFINITION: NodeDefinition = {
  type: 'action-card',
  label: 'Action Card',
  category: 'input',
  description: 'Node card with a generic parameter action.',
  inputs: [],
  outputs: [],
  params: [
    {
      key: 'target',
      label: 'Target',
      type: 'string',
      defaultValue: '',
      action: { id: 'choose', label: 'Choose target…' },
    },
  ],
}

function actionNode(params: Record<string, string> = {}): GraphNode {
  return {
    id: 'action-1',
    type: ACTION_DEFINITION.type,
    x: 10,
    y: 20,
    params: { ...defaultParams(ACTION_DEFINITION), ...params },
  }
}

describe('generic parameter actions', () => {
  it('renders an action button from parameter metadata and invokes the generic callback', () => {
    const onParamAction = vi.fn()
    const node = actionNode()
    const { rerender } = render(
      <NodeCard
        node={node}
        definition={ACTION_DEFINITION}
        x={node.x}
        y={node.y}
        selected={false}
        pendingPortId={null}
        onSelect={vi.fn()}
        onStartDrag={vi.fn()}
        onDelete={vi.fn()}
        onParamChange={vi.fn()}
        onPortClick={vi.fn()}
        onParamAction={onParamAction}
        collapsed={false}
        onToggleCollapsed={vi.fn()}
      />,
    )
    const button = screen.getByRole('button', { name: 'Choose target…' })
    expect(button).toBeTruthy()
    fireEvent.click(button)
    expect(onParamAction).toHaveBeenCalledWith('target')

    rerender(
      <NodeCard
        node={node}
        definition={ACTION_DEFINITION}
        x={node.x}
        y={node.y}
        selected={false}
        pendingPortId={null}
        onSelect={vi.fn()}
        onStartDrag={vi.fn()}
        onDelete={vi.fn()}
        onParamChange={vi.fn()}
        onPortClick={vi.fn()}
        onParamAction={onParamAction}
        collapsed={false}
        onToggleCollapsed={vi.fn()}
        activeParamKey="target"
      />,
    )
    expect(screen.getByRole('button', { name: 'Choose target…' })).toHaveProperty(
      'disabled',
      true,
    )
  })

  it('dispatches a custom registered parameter action through GraphEditor without node-type checks', async () => {
    previous = replaceNodeRegistry(createNodeRegistry())
    const active = getActiveNodeRegistry()
    const handler = vi.fn(async () => ({
      status: 'selected' as const,
      patch: { target: 'picked' },
    }))
    active.registerNode({
      definition: ACTION_DEFINITION,
      paramActions: { choose: handler },
    })

    const project: MaterialProject = {
      schemaVersion: 1,
      nodes: [actionNode()],
      connections: [],
      exportSettings: { resolution: '2k', format: 'jpg', jpgQuality: 0.9 },
    }
    const onChange = vi.fn()
    const readText = vi.fn(async (path: string) => ({ path, version: 'v1', text: '' }))
    render(
      <GraphEditor
        project={project}
        onChange={onChange}
        selectedNodeId={null}
        onSelectNode={() => undefined}
        actionServices={{ readText }}
        previewEngine={{ renderNodePreview: vi.fn(), dispose: vi.fn() }}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Choose target…' }))
    await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1))
    const updated = onChange.mock.calls[0][0] as MaterialProject
    expect(updated.nodes[0].params.target).toBe('picked')
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({
        param: expect.objectContaining({ key: 'target' }),
        services: expect.objectContaining({ readText }),
      }),
    )
    expect(getNodeDefinition('action-card')?.params[0].action?.label).toBe('Choose target…')
  })
})
