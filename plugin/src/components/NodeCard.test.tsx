// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defaultParams, getNodeDefinition } from '../graph/catalog'
import type { GraphNode } from '../graph/types'
import type { NodePreviewImage } from '../webgpu/nodePreviewRenderer'
import { NODE_PREVIEW_HEIGHT, NODE_PREVIEW_SIZE, NODE_WIDTH } from './graphLayout'
import { NodeCard } from './NodeCard'

afterEach(() => cleanup())

function makeNode(id: string, type: string): GraphNode {
  const definition = getNodeDefinition(type)
  if (!definition) throw new Error(`Unknown node type ${type}`)
  return { id, type, x: 12, y: 24, params: defaultParams(definition) }
}

function renderCard(
  type: string,
  preview?: Parameters<typeof NodeCard>[0]['preview'],
  id = 'node-1',
) {
  const node = makeNode(id, type)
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
      onSelect={vi.fn()}
      onStartDrag={vi.fn()}
      onDelete={vi.fn()}
      onParamChange={vi.fn()}
      onPortClick={vi.fn()}
      preview={preview}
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

  it('omits the inline texture preview for Compose Material', () => {
    const { container } = renderCard('compose-material')
    expect(container.querySelector('.node-preview')).toBeNull()
  })
})
