// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defaultParams, getNodeDefinition } from '../graph/catalog'
import type { GraphNode, ParamValues } from '../graph/types'
import type { NodePreviewImage } from '../webgpu/nodePreviewRenderer'
import { NODE_PREVIEW_HEIGHT, NODE_PREVIEW_SIZE, NODE_WIDTH } from './graphLayout'
import { NodeCard } from './NodeCard'

afterEach(() => cleanup())

function makeNode(id: string, type: string, overrides: Partial<ParamValues> = {}): GraphNode {
  const definition = getNodeDefinition(type)
  if (!definition) throw new Error(`Unknown node type ${type}`)
  const params = defaultParams(definition)
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) params[key] = value
  }
  return { id, type, x: 12, y: 24, params }
}

function renderCard(
  type: string,
  preview?: Parameters<typeof NodeCard>[0]['preview'],
  id = 'node-1',
  options: {
    collapsed?: boolean
    params?: Partial<ParamValues>
    onSelect?: () => void
    onStartDrag?: Parameters<typeof NodeCard>[0]['onStartDrag']
    onDelete?: () => void
    onToggleCollapsed?: () => void
  } = {},
) {
  const node = makeNode(id, type, options.params)
  const definition = getNodeDefinition(type)
  if (!definition) throw new Error(`Unknown node type ${type}`)
  return render(
    <NodeCard
      node={node}
      definition={definition}
      x={node.x}
      y={node.y}
      selected={false}
      pendingPortId={null}
      onSelect={options.onSelect ?? vi.fn()}
      onStartDrag={options.onStartDrag ?? vi.fn()}
      onDelete={options.onDelete ?? vi.fn()}
      onParamChange={vi.fn()}
      onPortClick={vi.fn()}
      preview={preview}
      collapsed={options.collapsed ?? false}
      onToggleCollapsed={options.onToggleCollapsed ?? vi.fn()}
    />,
  )
}

function previewImage(): NodePreviewImage {
  const pixels = new Uint8ClampedArray(NODE_PREVIEW_SIZE * NODE_PREVIEW_SIZE * 4)
  for (let offset = 0; offset < pixels.length; offset += 4) {
    pixels[offset] = 200
    pixels[offset + 3] = 255
  }
  return { width: NODE_PREVIEW_SIZE, height: NODE_PREVIEW_SIZE, pixels }
}

describe('NodeCard node previews', () => {
  it('renders a full-width preview band between the header and ports', () => {
    const { container } = renderCard('noise')
    const card = container.querySelector('.node-card') as HTMLElement
    expect(card.style.width).toBe(`${NODE_WIDTH}px`)
    const children = Array.from(card.children)
    expect(children[0].className).toBe('node-header')
    expect(children[1].className).toBe('node-preview')
    expect(children[2].className).toBe('node-ports')
    const preview = card.querySelector('.node-preview') as HTMLElement
    expect(preview.style.height).toBe(`${NODE_PREVIEW_HEIGHT}px`)
    expect(preview.dataset.nodePreviewId).toBe('node-1')
    expect(screen.getByText('Preview pending…')).toBeTruthy()
  })

  it('shows neutral placeholder text for unavailable previews without alerts', () => {
    const { container } = renderCard('noise', { status: 'unavailable', image: null })
    expect(screen.getByText('Preview unavailable')).toBeTruthy()
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(container.querySelector('[aria-live]')).toBeNull()
  })

  it('renders an accessible 128x128 canvas for ready previews', () => {
    renderCard('noise', { status: 'ready', image: previewImage() }, 'noise-7')
    const canvas = screen.getByRole('img', { name: 'Preview for Noise noise-7' })
    expect(canvas.tagName).toBe('CANVAS')
    expect(canvas.getAttribute('width')).toBe(String(NODE_PREVIEW_SIZE))
    expect(canvas.getAttribute('height')).toBe(String(NODE_PREVIEW_SIZE))
  })

  it('omits the preview area for non-previewable nodes such as Material Output', () => {
    const { container } = renderCard('material-output')
    expect(container.querySelector('.node-preview')).toBeNull()
    expect(container.querySelector('.node-preview-placeholder')).toBeNull()
  })

  it('styles preview surfaces and placeholders with Exo theme tokens', () => {
    const css = readFileSync(join(process.cwd(), 'src', 'styles.css'), 'utf8')
    const previewRule = /\.node-preview\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    const placeholderRule = /\.node-preview-placeholder\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(previewRule).toContain('width: 100%')
    expect(previewRule).toContain('var(--exo-bg)')
    expect(previewRule).toContain('var(--exo-border)')
    expect(placeholderRule).toContain('var(--exo-muted-fg)')
  })

  it('renders material port dots with a dedicated styled kind class', () => {
    const { container } = renderCard('compose-material')
    expect(container.querySelector('.port-dot.kind-material')).toBeTruthy()
    const css = readFileSync(join(process.cwd(), 'src', 'styles.css'), 'utf8')
    const rule = /\.port-dot\.kind-material\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(rule).toContain('var(--exo-accent)')
  })

  it('renders Mix port dots using the kind resolved from the selected Data Type', () => {
    const color = renderCard('mix', null, 'mix-color')
    expect(color.container.querySelectorAll('.port-dot.kind-color')).toHaveLength(3)
    expect(color.container.querySelectorAll('.port-dot.kind-gray')).toHaveLength(1)
    expect(color.container.querySelector('.port-dot.kind-any')).toBeNull()
    cleanup()

    const gray = renderCard('mix', null, 'mix-gray', { params: { dataType: 'gray' } })
    expect(gray.container.querySelectorAll('.port-dot.kind-gray')).toHaveLength(4)
    expect(gray.container.querySelectorAll('.port-dot.kind-color')).toHaveLength(0)
    cleanup()

    const normal = renderCard('mix', null, 'mix-normal', { params: { dataType: 'normal' } })
    expect(normal.container.querySelectorAll('.port-dot.kind-normal')).toHaveLength(3)
    expect(normal.container.querySelectorAll('.port-dot.kind-color')).toHaveLength(0)
  })

  it('omits the inline texture preview for Compose Material', () => {
    const { container } = renderCard('compose-material')
    expect(container.querySelector('.node-preview')).toBeNull()
  })
})

describe('NodeCard collapse toggle', () => {
  it('exposes an accessible header toggle whose aria-expanded reflects state', () => {
    const { rerender } = renderCard('noise', null, 'noise-1', { collapsed: false })
    const expandedButton = screen.getByRole('button', { name: 'Collapse noise-1' })
    expect(expandedButton.getAttribute('aria-expanded')).toBe('true')

    const node = makeNode('noise-1', 'noise')
    const definition = getNodeDefinition('noise')
    if (!definition) throw new Error('Missing Noise definition')
    rerender(
      <NodeCard
        node={node}
        definition={definition}
        x={node.x}
        y={node.y}
        selected={false}
        pendingPortId={null}
        onSelect={vi.fn()}
        onStartDrag={vi.fn()}
        onDelete={vi.fn()}
        onParamChange={vi.fn()}
        onPortClick={vi.fn()}
        collapsed
        onToggleCollapsed={vi.fn()}
      />,
    )
    const collapsedButton = screen.getByRole('button', { name: 'Expand noise-1' })
    expect(collapsedButton.getAttribute('aria-expanded')).toBe('false')
  })

  it('hides preview and ports while collapsed and restores them when expanded', () => {
    const node = makeNode('noise-1', 'noise')
    const definition = getNodeDefinition('noise')
    if (!definition) throw new Error('Missing Noise definition')
    const props = {
      node,
      definition,
      x: node.x,
      y: node.y,
      selected: false,
      pendingPortId: null,
      onSelect: vi.fn(),
      onStartDrag: vi.fn(),
      onDelete: vi.fn(),
      onParamChange: vi.fn(),
      onPortClick: vi.fn(),
    }
    const { container, rerender } = render(
      <NodeCard {...props} collapsed onToggleCollapsed={vi.fn()} />,
    )
    const collapsed = container.querySelector('.node-card') as HTMLElement
    expect(collapsed.classList.contains('collapsed')).toBe(true)
    expect(collapsed.querySelector('.node-preview')).toBeNull()
    expect(collapsed.querySelector('[data-node-preview-id]')).toBeNull()
    expect(collapsed.querySelector('.node-ports')).toBeNull()
    expect(collapsed.querySelectorAll('[data-port-id]')).toHaveLength(0)
    expect(collapsed.querySelector('.node-header')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Delete noise-1' })).toBeTruthy()
    expect(screen.getByLabelText('Scale')).toBeTruthy()

    rerender(<NodeCard {...props} collapsed={false} onToggleCollapsed={vi.fn()} />)
    const expanded = container.querySelector('.node-card') as HTMLElement
    expect(expanded.classList.contains('collapsed')).toBe(false)
    expect(expanded.querySelector('.node-preview')).toBeTruthy()
    expect(expanded.querySelector('.node-ports')).toBeTruthy()
    expect(expanded.querySelectorAll('[data-port-id]').length).toBeGreaterThan(0)
    expect(screen.getByLabelText('Scale')).toBeTruthy()
  })

  it('collapses the ports of a node without an inline preview', () => {
    const { container } = renderCard('material-output', null, 'out-1', { collapsed: true })
    const card = container.querySelector('.node-card') as HTMLElement
    expect(card.querySelector('.node-preview')).toBeNull()
    expect(card.querySelector('.node-ports')).toBeNull()
    expect(card.querySelectorAll('[data-port-id]')).toHaveLength(0)
    expect(screen.getByRole('button', { name: 'Delete out-1' })).toBeTruthy()
  })

  it('toggles without starting a drag, selecting, or deleting the node', () => {
    const onSelect = vi.fn()
    const onStartDrag = vi.fn()
    const onDelete = vi.fn()
    const onToggleCollapsed = vi.fn()
    renderCard('noise', null, 'noise-1', {
      onSelect,
      onStartDrag,
      onDelete,
      onToggleCollapsed,
    })
    const toggle = screen.getByRole('button', { name: 'Collapse noise-1' })
    fireEvent.mouseDown(toggle, { button: 0 })
    fireEvent.click(toggle)
    expect(onToggleCollapsed).toHaveBeenCalledTimes(1)
    expect(onStartDrag).not.toHaveBeenCalled()
    expect(onSelect).not.toHaveBeenCalled()
    expect(onDelete).not.toHaveBeenCalled()
  })

  it('styles collapsed cards and the toggle with Exo theme tokens', () => {
    const css = readFileSync(join(process.cwd(), 'src', 'styles.css'), 'utf8')
    const toggleRule = /\.node-collapse\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    const collapsedRule = /\.node-card\.collapsed\s+\.node-header\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(toggleRule).toContain('var(--exo-fg)')
    expect(collapsedRule).toContain('border-bottom: none')
    expect(collapsedRule).toContain('var(--exo-radius)')
  })
})

describe('NodeCard numeric parameters', () => {
  it('renders a slider and editable field and routes both through onParamChange', () => {
    const node = makeNode('noise-1', 'noise')
    const definition = getNodeDefinition('noise')
    if (!definition) throw new Error('Unknown node type noise')
    const onParamChange = vi.fn()
    render(
      <NodeCard
        node={node}
        definition={definition}
        x={node.x}
        y={node.y}
        selected={false}
        pendingPortId={null}
        onSelect={vi.fn()}
        onStartDrag={vi.fn()}
        onDelete={vi.fn()}
        onParamChange={onParamChange}
        onPortClick={vi.fn()}
        collapsed={false}
        onToggleCollapsed={vi.fn()}
      />,
    )

    const field = screen.getByLabelText('Scale') as HTMLInputElement
    const slider = screen.getByRole('slider', { name: 'Scale slider' }) as HTMLInputElement
    expect(field.type).toBe('text')
    expect(field.getAttribute('inputmode')).toBe('decimal')
    expect(field.value).toBe('8')
    expect(slider.type).toBe('range')
    expect(slider.getAttribute('min')).toBe('1')
    expect(slider.getAttribute('step')).toBe('1')
    expect(document.querySelector('input[type="number"]')).toBeNull()

    fireEvent.change(slider, { target: { value: '5' } })
    expect(onParamChange).toHaveBeenCalledWith('scale', 5)

    onParamChange.mockClear()
    fireEvent.change(field, { target: { value: '12' } })
    expect(onParamChange).toHaveBeenCalledWith('scale', 12)
  })

  it('keeps non-numeric parameter controls unchanged', () => {
    renderCard('material')
    const folder = screen.getByLabelText('Material folder') as HTMLInputElement
    expect(folder.type).toBe('text')
    expect(folder.value).toBe('')
    expect(screen.queryByRole('slider')).toBeNull()
    expect(screen.getByRole('button', { name: 'Pick material…' })).toBeTruthy()
  })
})
