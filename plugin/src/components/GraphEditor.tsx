import { useEffect, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent } from 'react'
import type { ParamActionServices } from '../framework/nodeContract'
import { getNodeDefinition, getNodeRegistration, listNodeDefinitions } from '../framework/nodeRegistry'
import {
  addConnection,
  addNode,
  moveNode,
  removeConnection,
  removeNode,
  updateNodeParams,
} from '../graph/project'
import type { MaterialProject, NodeCategory, ParamValue, PortRef } from '../graph/types'
import { checkNewConnection } from '../graph/validate'
import type {
  DebounceScheduler,
  NodePreviewState,
} from '../webgpu/nodePreviewController'
import { NodePreviewController } from '../webgpu/nodePreviewController'
import type { NodePreviewEngine } from '../webgpu/nodePreviewRenderer'
import { NodePreviewRenderer } from '../webgpu/nodePreviewRenderer'
import type { PreviewWorkspaceReader } from '../webgpu/workspaceSources'
import {
  MAX_ZOOM,
  MIN_ZOOM,
  NODE_PREVIEW_HEIGHT,
  NODE_WIDTH,
  ZOOM_STEP,
  hasNodePreview,
  normalizeWheelDelta,
  portAnchorY,
  resetViewport,
  screenDeltaToGraphDelta,
  screenToGraph,
  wheelZoomFactor,
  zoomViewportAroundAnchor,
} from './graphLayout'
import type { Viewport } from './graphLayout'
import { NodeCard } from './NodeCard'

interface GraphEditorProps {
  project: MaterialProject
  onChange: (project: MaterialProject) => void
  selectedNodeId: string | null
  onSelectNode: (nodeId: string | null) => void
  actionServices?: ParamActionServices | null
  workspace?: PreviewWorkspaceReader | null
  previewEngine?: NodePreviewEngine
  previewDebounceMs?: number
  previewDebounce?: DebounceScheduler
}

type PortDirection = 'input' | 'output'
type ToolMode = 'edit' | 'pan' | 'zoom'

interface PortRefWithDirection extends PortRef {
  direction: PortDirection
}

interface NodePosition {
  x: number
  y: number
}

interface DragState {
  nodeId: string
  startX: number
  startY: number
  originX: number
  originY: number
}

interface PortDragTracking {
  start: PortRefWithDirection
  startClientX: number
  startClientY: number
  active: boolean
  pointer: { x: number; y: number } | null
  target: PortRefWithDirection | null
  targetError: string | null
  from: PortRef | null
  to: PortRef | null
}

interface ActivePortDrag {
  start: PortRefWithDirection
  pointer: { x: number; y: number }
  target: PortRefWithDirection | null
  targetError: string | null
}

const PORT_DRAG_THRESHOLD = 4

const ADD_NODE_CATEGORIES: ReadonlyArray<{ category: NodeCategory; label: string }> = [
  { category: 'generator', label: 'Generator' },
  { category: 'input', label: 'Input' },
  { category: 'filter', label: 'Filter' },
  { category: 'blend', label: 'Blend' },
  { category: 'ramp', label: 'Ramp' },
  { category: 'math', label: 'Math' },
  { category: 'channel', label: 'Channel' },
  { category: 'material', label: 'Material' },
  { category: 'output', label: 'Output' },
]

function wirePath(fromX: number, fromY: number, toX: number, toY: number): string {
  const curve = Math.max(40, Math.abs(toX - fromX) / 2)
  return `M ${fromX} ${fromY} C ${fromX + curve} ${fromY}, ${toX - curve} ${toY}, ${toX} ${toY}`
}

function buildWires(
  project: MaterialProject,
  positions: Map<string, NodePosition>,
  collapsedNodeIds: ReadonlySet<string>,
): Array<{ id: string; d: string }> {
  const wires: Array<{ id: string; d: string }> = []
  for (const connection of project.connections) {
    const source = project.nodes.find((node) => node.id === connection.from.nodeId)
    const target = project.nodes.find((node) => node.id === connection.to.nodeId)
    if (!source || !target) continue
    const sourcePosition = positions.get(source.id)
    const targetPosition = positions.get(target.id)
    if (!sourcePosition || !targetPosition) continue
    const sourceDefinition = getNodeDefinition(source.type)
    const targetDefinition = getNodeDefinition(target.type)
    if (!sourceDefinition || !targetDefinition) continue
    const outputIndex = sourceDefinition.outputs.findIndex(
      (port) => port.id === connection.from.portId,
    )
    const inputIndex = targetDefinition.inputs.findIndex(
      (port) => port.id === connection.to.portId,
    )
    if (outputIndex < 0 || inputIndex < 0) continue
    const sourcePreviewHeight = hasNodePreview(sourceDefinition) ? NODE_PREVIEW_HEIGHT : 0
    const targetPreviewHeight = hasNodePreview(targetDefinition) ? NODE_PREVIEW_HEIGHT : 0
    const sx = sourcePosition.x + NODE_WIDTH
    const sy =
      sourcePosition.y +
      portAnchorY(outputIndex, sourcePreviewHeight, collapsedNodeIds.has(source.id))
    const tx = targetPosition.x
    const ty =
      targetPosition.y +
      portAnchorY(inputIndex, targetPreviewHeight, collapsedNodeIds.has(target.id))
    wires.push({
      id: connection.id,
      d: wirePath(sx, sy, tx, ty),
    })
  }
  return wires
}

function findPortAnchor(
  project: MaterialProject,
  positions: Map<string, NodePosition>,
  ref: PortRefWithDirection,
  collapsedNodeIds: ReadonlySet<string>,
): { x: number; y: number } | null {
  const node = project.nodes.find((item) => item.id === ref.nodeId)
  if (!node) return null
  const position = positions.get(node.id)
  if (!position) return null
  const definition = getNodeDefinition(node.type)
  if (!definition) return null
  const ports = ref.direction === 'input' ? definition.inputs : definition.outputs
  const index = ports.findIndex((port) => port.id === ref.portId)
  if (index < 0) return null
  const previewHeight = hasNodePreview(definition) ? NODE_PREVIEW_HEIGHT : 0
  return {
    x: ref.direction === 'input' ? position.x : position.x + NODE_WIDTH,
    y: position.y + portAnchorY(index, previewHeight, collapsedNodeIds.has(node.id)),
  }
}

function portFromTarget(target: EventTarget | null): PortRefWithDirection | null {
  if (!(target instanceof Element)) return null
  const element = target.closest('[data-port-id]')
  if (!(element instanceof HTMLElement)) return null
  const nodeId = element.dataset.portNodeId
  const portId = element.dataset.portId
  const direction = element.dataset.portDirection
  if (!nodeId || !portId || (direction !== 'input' && direction !== 'output')) return null
  return { nodeId, portId, direction }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  const element = target.closest('input, select, textarea, [contenteditable]')
  if (!element) return false
  const tag = element.tagName.toLowerCase()
  if (tag === 'input' || tag === 'select' || tag === 'textarea') return true
  const contentEditable = element.getAttribute('contenteditable')
  return contentEditable !== null && contentEditable.toLowerCase() !== 'false'
}

function isSpaceBlockedTarget(target: EventTarget | null): boolean {
  if (isEditableTarget(target)) return true
  if (!(target instanceof Element)) return false
  return Boolean(target.closest('button'))
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (isEditableTarget(target)) return true
  if (!(target instanceof Element)) return false
  return Boolean(target.closest('button, a, label'))
}

export function GraphEditor({
  project,
  onChange,
  selectedNodeId,
  onSelectNode,
  actionServices = null,
  workspace = null,
  previewEngine,
  previewDebounceMs,
  previewDebounce,
}: GraphEditorProps) {
  const [openCategory, setOpenCategory] = useState<NodeCategory | null>(null)
  const [previewStates, setPreviewStates] = useState<ReadonlyMap<string, NodePreviewState>>(
    () => new Map(),
  )
  const [collapsedNodeIds, setCollapsedNodeIds] = useState<ReadonlySet<string>>(() => new Set())
  const collapsedNodeIdsRef = useRef(collapsedNodeIds)
  collapsedNodeIdsRef.current = collapsedNodeIds
  const previewControllerRef = useRef<NodePreviewController | null>(null)
  const addMenuRef = useRef<HTMLDivElement | null>(null)
  const addTriggerRefs = useRef<Partial<Record<NodeCategory, HTMLButtonElement | null>>>({})
  const [pending, setPending] = useState<PortRef | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [activeAction, setActiveAction] = useState<{ nodeId: string; paramKey: string } | null>(
    null,
  )
  const actionRef = useRef<string | null>(null)
  const [selectedConnectionId, setSelectedConnectionId] = useState<string | null>(null)
  const [portDrag, setPortDrag] = useState<ActivePortDrag | null>(null)
  const [dragPosition, setDragPosition] = useState<{ nodeId: string; x: number; y: number } | null>(
    null,
  )
  const [tool, setTool] = useState<ToolMode>('edit')
  const [viewport, setViewport] = useState<Viewport>(() => resetViewport())
  const viewportRef = useRef(viewport)
  const spaceHeldRef = useRef(false)
  const dragRef = useRef<DragState | null>(null)
  const canvasRef = useRef<HTMLDivElement | null>(null)
  const portDragRef = useRef<PortDragTracking | null>(null)
  const portDragCleanupRef = useRef<(() => void) | null>(null)
  const suppressPortClickRef = useRef(false)
  const suppressClickTimerRef = useRef<number | null>(null)
  const panCleanupRef = useRef<(() => void) | null>(null)
  const panClickSuppressionRef = useRef(false)
  const panClickTimerRef = useRef<number | null>(null)
  const projectRef = useRef(project)
  projectRef.current = project
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  useEffect(() => {
    const engine = previewEngine ?? new NodePreviewRenderer()
    const controller = new NodePreviewController({
      engine,
      workspace,
      debounceMs: previewDebounceMs,
      debounce: previewDebounce,
    })
    previewControllerRef.current = controller
    const unsubscribe = controller.subscribe(() => {
      setPreviewStates(controller.getStates())
    })
    controller.setCollapsedNodes(collapsedNodeIdsRef.current)
    controller.setProject(projectRef.current)
    setPreviewStates(controller.getStates())
    return () => {
      unsubscribe()
      previewControllerRef.current = null
      controller.dispose()
    }
  }, [previewEngine, workspace, previewDebounceMs, previewDebounce])

  useEffect(() => {
    previewControllerRef.current?.setProject(project)
  }, [project])

  useEffect(() => {
    setCollapsedNodeIds((current) => {
      if (current.size === 0) return current
      const nodeIds = new Set(project.nodes.map((node) => node.id))
      let changed = false
      const next = new Set<string>()
      for (const nodeId of current) {
        if (nodeIds.has(nodeId)) next.add(nodeId)
        else changed = true
      }
      return changed ? next : current
    })
  }, [project.nodes])

  const collapsedIdsKey = [...collapsedNodeIds].sort().join('|')
  useEffect(() => {
    previewControllerRef.current?.setCollapsedNodes(collapsedNodeIdsRef.current)
  }, [collapsedIdsKey])

  const previewableIdsKey = project.nodes
    .filter((node) => {
      const definition = getNodeDefinition(node.type)
      return definition ? hasNodePreview(definition) : false
    })
    .map((node) => node.id)
    .join('|')

  useEffect(() => {
    const controller = previewControllerRef.current
    if (!controller) return
    const canvas = canvasRef.current
    const elements = canvas
      ? Array.from(canvas.querySelectorAll<HTMLElement>('[data-node-preview-id]'))
      : []
    if (typeof IntersectionObserver === 'undefined') {
      controller.setVisibleNodes(null)
      return
    }
    controller.setVisibleNodes(new Set())
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const element = entry.target as HTMLElement
          const nodeId = element.dataset.nodePreviewId
          if (nodeId) controller.setNodeVisible(nodeId, entry.isIntersecting)
        }
      },
      { root: canvas, threshold: 0 },
    )
    for (const element of elements) observer.observe(element)
    return () => observer.disconnect()
  }, [
    previewableIdsKey,
    collapsedIdsKey,
    previewEngine,
    workspace,
    previewDebounceMs,
    previewDebounce,
  ])

  const applyViewport = (next: Viewport) => {
    viewportRef.current = next
    setViewport(next)
  }

  const positions = new Map<string, NodePosition>()
  for (const node of project.nodes) {
    positions.set(node.id, {
      x: dragPosition?.nodeId === node.id ? dragPosition.x : node.x,
      y: dragPosition?.nodeId === node.id ? dragPosition.y : node.y,
    })
  }
  const wires = buildWires(project, positions, collapsedNodeIds)
  const selectedConnectionExists =
    selectedConnectionId !== null &&
    project.connections.some((connection) => connection.id === selectedConnectionId)

  let pendingWire: { d: string; forbidden: boolean; freePoint: { x: number; y: number } } | null =
    null
  if (portDrag) {
    const startAnchor = findPortAnchor(project, positions, portDrag.start, collapsedNodeIds)
    if (startAnchor) {
      const targetAnchor =
        portDrag.target && portDrag.target.direction !== portDrag.start.direction
          ? findPortAnchor(project, positions, portDrag.target, collapsedNodeIds)
          : null
      const freePoint = targetAnchor ?? portDrag.pointer
      const from = portDrag.start.direction === 'output' ? startAnchor : freePoint
      const to = portDrag.start.direction === 'output' ? freePoint : startAnchor
      pendingWire = {
        d: wirePath(from.x, from.y, to.x, to.y),
        forbidden: Boolean(portDrag.targetError),
        freePoint,
      }
    }
  }

  useEffect(() => {
    return () => {
      portDragCleanupRef.current?.()
      portDragCleanupRef.current = null
      portDragRef.current = null
      panCleanupRef.current?.()
      panCleanupRef.current = null
      if (suppressClickTimerRef.current !== null) {
        window.clearTimeout(suppressClickTimerRef.current)
        suppressClickTimerRef.current = null
      }
      if (panClickTimerRef.current !== null) {
        window.clearTimeout(panClickTimerRef.current)
        panClickTimerRef.current = null
      }
    }
  }, [])

  useEffect(() => {
    if (openCategory === null) return
    const handleDismissKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      const trigger = addTriggerRefs.current[openCategory]
      setOpenCategory(null)
      trigger?.focus()
    }
    const handleOutsideMouseDown = (event: MouseEvent) => {
      if (event.target instanceof Node && addMenuRef.current?.contains(event.target)) return
      setOpenCategory(null)
    }
    document.addEventListener('keydown', handleDismissKeyDown)
    document.addEventListener('mousedown', handleOutsideMouseDown)
    return () => {
      document.removeEventListener('keydown', handleDismissKeyDown)
      document.removeEventListener('mousedown', handleOutsideMouseDown)
    }
  }, [openCategory])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== ' ' && event.code !== 'Space') return
      if (
        isSpaceBlockedTarget(event.target) ||
        isSpaceBlockedTarget(document.activeElement)
      ) {
        return
      }
      const canvasFocused =
        canvasRef.current !== null &&
        (document.activeElement === canvasRef.current || event.target === canvasRef.current)
      if (event.repeat) {
        if (canvasFocused) event.preventDefault()
        return
      }
      spaceHeldRef.current = true
      if (canvasFocused) event.preventDefault()
    }
    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.key !== ' ' && event.code !== 'Space') return
      spaceHeldRef.current = false
    }
    const handleBlur = () => {
      spaceHeldRef.current = false
    }
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('keyup', handleKeyUp)
    window.addEventListener('blur', handleBlur)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('keyup', handleKeyUp)
      window.removeEventListener('blur', handleBlur)
    }
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = canvas.getBoundingClientRect()
      const anchor = {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      }
      const deltaY = normalizeWheelDelta(event.deltaY, event.deltaMode)
      const current = viewportRef.current
      applyViewport(
        zoomViewportAroundAnchor(current, current.zoom * wheelZoomFactor(deltaY), anchor),
      )
    }
    canvas.addEventListener('wheel', handleWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', handleWheel)
  }, [])

  useEffect(() => {
    if (
      selectedConnectionId &&
      !project.connections.some((connection) => connection.id === selectedConnectionId)
    ) {
      setSelectedConnectionId(null)
    }
  }, [project, selectedConnectionId])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Delete' && event.key !== 'Backspace') return
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (!selectedConnectionId) return
      if (!project.connections.some((connection) => connection.id === selectedConnectionId)) return
      if (isEditableTarget(event.target)) return
      event.preventDefault()
      setMessage(null)
      onChange(removeConnection(project, selectedConnectionId))
      setSelectedConnectionId(null)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onChange, project, selectedConnectionId])

  const clientToCanvas = (clientX: number, clientY: number): { x: number; y: number } => {
    const canvas = canvasRef.current
    if (!canvas) return { x: clientX, y: clientY }
    const rect = canvas.getBoundingClientRect()
    return screenToGraph(viewportRef.current, {
      x: clientX - rect.left + canvas.scrollLeft,
      y: clientY - rect.top + canvas.scrollTop,
    })
  }

  const evaluateConnectionTarget = (
    start: PortRefWithDirection,
    target: PortRefWithDirection | null,
  ): { targetError: string | null; from: PortRef | null; to: PortRef | null } => {
    if (!target) return { targetError: null, from: null, to: null }
    if (target.direction === start.direction) {
      return {
        targetError: `Cannot connect two ${start.direction} ports.`,
        from: null,
        to: null,
      }
    }
    const from =
      start.direction === 'output'
        ? { nodeId: start.nodeId, portId: start.portId }
        : { nodeId: target.nodeId, portId: target.portId }
    const to =
      start.direction === 'output'
        ? { nodeId: target.nodeId, portId: target.portId }
        : { nodeId: start.nodeId, portId: start.portId }
    return {
      targetError: checkNewConnection(projectRef.current, from, to),
      from,
      to,
    }
  }

  const handleAddNode = (type: string) => {
    setMessage(null)
    onChange(addNode(project, type))
    setOpenCategory(null)
  }

  const handlePortClick = (nodeId: string, portId: string, direction: PortDirection) => {
    if (suppressPortClickRef.current) {
      suppressPortClickRef.current = false
      return
    }
    if (direction === 'output') {
      setMessage(null)
      if (pending?.nodeId === nodeId && pending.portId === portId) {
        setPending(null)
      } else {
        setPending({ nodeId, portId })
      }
      return
    }
    if (!pending) {
      setMessage('Select an output port first, then an input port.')
      return
    }
    const result = addConnection(project, pending, { nodeId, portId })
    setPending(null)
    if (!result.ok) {
      setMessage(result.error)
      return
    }
    setMessage(null)
    onChange(result.project)
  }

  const handlePortMouseDown = (
    nodeId: string,
    portId: string,
    direction: PortDirection,
    event: ReactMouseEvent<HTMLButtonElement>,
  ) => {
    if (event.button !== 0) return
    event.stopPropagation()
    event.preventDefault()

    portDragCleanupRef.current?.()
    portDragCleanupRef.current = null
    portDragRef.current = null
    setPortDrag(null)
    suppressPortClickRef.current = false
    if (suppressClickTimerRef.current !== null) {
      window.clearTimeout(suppressClickTimerRef.current)
      suppressClickTimerRef.current = null
    }

    const current: PortDragTracking = {
      start: { nodeId, portId, direction },
      startClientX: event.clientX,
      startClientY: event.clientY,
      active: false,
      pointer: null,
      target: null,
      targetError: null,
      from: null,
      to: null,
    }
    portDragRef.current = current

    function setCurrentTarget(target: PortRefWithDirection | null) {
      const evaluation = evaluateConnectionTarget(current.start, target)
      current.target = target
      current.targetError = evaluation.targetError
      current.from = evaluation.from
      current.to = evaluation.to
    }

    function syncActiveState(pointer: { x: number; y: number }) {
      setPortDrag({
        start: current.start,
        pointer,
        target: current.target,
        targetError: current.targetError,
      })
    }

    function cleanup() {
      window.removeEventListener('mousemove', handleMove)
      window.removeEventListener('mouseup', handleUp)
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('blur', handleBlur)
      if (portDragRef.current === current) portDragRef.current = null
      if (portDragCleanupRef.current === cleanup) portDragCleanupRef.current = null
    }

    function cancel() {
      cleanup()
      setPortDrag(null)
    }

    function handleMove(moveEvent: MouseEvent) {
      if (portDragRef.current !== current) return
      if (!current.active) {
        const dx = moveEvent.clientX - current.startClientX
        const dy = moveEvent.clientY - current.startClientY
        if (Math.hypot(dx, dy) < PORT_DRAG_THRESHOLD) return
        current.active = true
        suppressPortClickRef.current = true
        setPending(null)
        setMessage(null)
      }
      const pointer = clientToCanvas(moveEvent.clientX, moveEvent.clientY)
      current.pointer = pointer
      setCurrentTarget(portFromTarget(moveEvent.target))
      syncActiveState(pointer)
    }

    function handleUp(upEvent: MouseEvent) {
      if (portDragRef.current !== current) return
      if (!current.active) {
        cleanup()
        return
      }
      const releaseTarget = portFromTarget(upEvent.target) ?? current.target
      const evaluation = evaluateConnectionTarget(current.start, releaseTarget)
      cleanup()
      setPortDrag(null)
      suppressPortClickRef.current = true
      if (suppressClickTimerRef.current !== null) {
        window.clearTimeout(suppressClickTimerRef.current)
      }
      suppressClickTimerRef.current = window.setTimeout(() => {
        suppressPortClickRef.current = false
        suppressClickTimerRef.current = null
      }, 0)
      if (!releaseTarget) return
      if (evaluation.targetError) {
        setMessage(evaluation.targetError)
        return
      }
      if (!evaluation.from || !evaluation.to) return
      const result = addConnection(projectRef.current, evaluation.from, evaluation.to)
      if (!result.ok) {
        setMessage(result.error)
        return
      }
      setMessage(null)
      onChangeRef.current(result.project)
    }

    function handleKeyDown(keyEvent: KeyboardEvent) {
      if (keyEvent.key !== 'Escape') return
      if (portDragRef.current !== current) return
      keyEvent.preventDefault()
      cancel()
    }

    function handleBlur() {
      if (portDragRef.current !== current) return
      cancel()
    }

    portDragCleanupRef.current = cleanup
    window.addEventListener('mousemove', handleMove)
    window.addEventListener('mouseup', handleUp)
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('blur', handleBlur)
  }

  const handleStartDrag = (
    nodeId: string,
    event: { clientX: number; clientY: number; preventDefault: () => void },
  ) => {
    event.preventDefault()
    onSelectNode(nodeId)
    const node = project.nodes.find((item) => item.id === nodeId)
    if (!node) return
    dragRef.current = {
      nodeId,
      startX: event.clientX,
      startY: event.clientY,
      originX: node.x,
      originY: node.y,
    }
    previewControllerRef.current?.setDragging(true)
    setDragPosition({ nodeId, x: node.x, y: node.y })

    const handleMove = (moveEvent: MouseEvent) => {
      const drag = dragRef.current
      if (!drag) return
      const delta = screenDeltaToGraphDelta(viewportRef.current, {
        x: moveEvent.clientX - drag.startX,
        y: moveEvent.clientY - drag.startY,
      })
      setDragPosition({
        nodeId: drag.nodeId,
        x: drag.originX + delta.x,
        y: drag.originY + delta.y,
      })
    }
    const handleUp = (upEvent: MouseEvent) => {
      const drag = dragRef.current
      if (!drag) return
      const delta = screenDeltaToGraphDelta(viewportRef.current, {
        x: upEvent.clientX - drag.startX,
        y: upEvent.clientY - drag.startY,
      })
      const x = drag.originX + delta.x
      const y = drag.originY + delta.y
      dragRef.current = null
      window.removeEventListener('mousemove', handleMove)
      window.removeEventListener('mouseup', handleUp)
      setDragPosition(null)
      previewControllerRef.current?.setDragging(false)
      if (x !== drag.originX || y !== drag.originY) {
        onChangeRef.current(
          moveNode(projectRef.current, drag.nodeId, Math.round(x), Math.round(y)),
        )
      }
    }
    window.addEventListener('mousemove', handleMove)
    window.addEventListener('mouseup', handleUp)
  }

  const handleDelete = (nodeId: string) => {
    setPending((current) => (current?.nodeId === nodeId ? null : current))
    setMessage(null)
    if (selectedNodeId === nodeId) onSelectNode(null)
    onChange(removeNode(project, nodeId))
  }

  const handleToggleCollapsed = (nodeId: string) => {
    setCollapsedNodeIds((current) => {
      const next = new Set(current)
      if (next.has(nodeId)) next.delete(nodeId)
      else next.add(nodeId)
      return next
    })
  }

  const handleRemoveSelectedConnection = () => {
    if (!selectedConnectionId) return
    if (!project.connections.some((connection) => connection.id === selectedConnectionId)) {
      setSelectedConnectionId(null)
      return
    }
    setMessage(null)
    onChange(removeConnection(project, selectedConnectionId))
    setSelectedConnectionId(null)
  }

  const handleParamChange = (nodeId: string, key: string, value: ParamValue) => {
    onChange(updateNodeParams(project, nodeId, { [key]: value }))
  }

  const handleParamAction = async (nodeId: string, paramKey: string) => {
    if (!actionServices || actionRef.current !== null) return
    const node = projectRef.current.nodes.find((candidate) => candidate.id === nodeId)
    if (!node) return
    const definition = getNodeDefinition(node.type)
    const param = definition?.params.find((candidate) => candidate.key === paramKey)
    const actionId = param?.action?.id
    const handler =
      actionId !== undefined ? getNodeRegistration(node.type)?.paramActions?.[actionId] : undefined
    if (!param || !handler) return

    const key = `${nodeId}:${paramKey}`
    actionRef.current = key
    setActiveAction({ nodeId, paramKey })
    setMessage(null)
    try {
      const outcome = await handler({ node, param, services: actionServices })
      if (!projectRef.current.nodes.some((candidate) => candidate.id === nodeId)) return
      if (outcome.status === 'selected') {
        onChangeRef.current(updateNodeParams(projectRef.current, nodeId, outcome.patch))
      } else if (outcome.status === 'error') {
        setMessage(outcome.error)
      }
    } catch (error) {
      setMessage(
        `Could not run ${param.action?.label ?? param.label}: ${error instanceof Error ? error.message : String(error)}`,
      )
    } finally {
      actionRef.current = null
      setActiveAction(null)
    }
  }

  const suppressNextPanClick = () => {
    panClickSuppressionRef.current = true
    if (panClickTimerRef.current !== null) {
      window.clearTimeout(panClickTimerRef.current)
    }
    panClickTimerRef.current = window.setTimeout(() => {
      panClickSuppressionRef.current = false
      panClickTimerRef.current = null
    }, 0)
  }

  const startPan = (startX: number, startY: number) => {
    panCleanupRef.current?.()
    const startViewport = viewportRef.current
    const handleMove = (moveEvent: MouseEvent) => {
      applyViewport({
        x: startViewport.x + (moveEvent.clientX - startX),
        y: startViewport.y + (moveEvent.clientY - startY),
        zoom: startViewport.zoom,
      })
    }
    const cleanup = () => {
      window.removeEventListener('mousemove', handleMove)
      window.removeEventListener('mouseup', handleUp)
      window.removeEventListener('blur', handleBlur)
      if (panCleanupRef.current === cleanup) panCleanupRef.current = null
    }
    const handleUp = () => {
      suppressNextPanClick()
      cleanup()
    }
    const handleBlur = () => {
      cleanup()
    }
    panCleanupRef.current = cleanup
    window.addEventListener('mousemove', handleMove)
    window.addEventListener('mouseup', handleUp)
    window.addEventListener('blur', handleBlur)
  }

  const handleCanvasMouseDownCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
    const isPrimary = event.button === 0
    const isMiddle = event.button === 1
    const isRight = event.button === 2
    const isPanGesture =
      (tool === 'pan' && isPrimary) ||
      isMiddle ||
      isRight ||
      (isPrimary && spaceHeldRef.current)

    if (isPanGesture) {
      event.preventDefault()
      event.stopPropagation()
      event.currentTarget.focus()
      startPan(event.clientX, event.clientY)
      return
    }

    if (!isSpaceBlockedTarget(event.target)) {
      event.currentTarget.focus()
    }

    if (tool === 'zoom' && isPrimary && !isInteractiveTarget(event.target)) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  const handleCanvasClickCapture = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (panClickSuppressionRef.current) {
      panClickSuppressionRef.current = false
      if (panClickTimerRef.current !== null) {
        window.clearTimeout(panClickTimerRef.current)
        panClickTimerRef.current = null
      }
      event.preventDefault()
      event.stopPropagation()
      return
    }
    if (tool === 'zoom' && !isInteractiveTarget(event.target)) {
      event.preventDefault()
      event.stopPropagation()
      const rect = event.currentTarget.getBoundingClientRect()
      const anchor = {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      }
      const current = viewportRef.current
      const factor = event.shiftKey ? 1 / ZOOM_STEP : ZOOM_STEP
      applyViewport(zoomViewportAroundAnchor(current, current.zoom * factor, anchor))
    }
  }

  const handleZoomStep = (factor: number) => {
    const rect = canvasRef.current?.getBoundingClientRect()
    const anchor = rect ? { x: rect.width / 2, y: rect.height / 2 } : { x: 0, y: 0 }
    const current = viewportRef.current
    applyViewport(zoomViewportAroundAnchor(current, current.zoom * factor, anchor))
  }

  const handleResetView = () => {
    applyViewport(resetViewport())
  }

  return (
    <div className="graph-editor">
      <div className="graph-toolbar">
        <div ref={addMenuRef} className="node-add-menus">
          {ADD_NODE_CATEGORIES.map(({ category, label }) => {
            const open = openCategory === category
            const menuId = `node-add-menu-${category}`
            const triggerId = `${menuId}-trigger`
            const items = listNodeDefinitions().filter(
              (definition) => definition.category === category,
            )
            return (
              <div className="node-add-menu" key={category}>
                <button
                  type="button"
                  id={triggerId}
                  ref={(element) => {
                    addTriggerRefs.current[category] = element
                  }}
                  aria-expanded={open}
                  aria-controls={menuId}
                  onClick={() =>
                    setOpenCategory((current) => (current === category ? null : category))
                  }
                >
                  {label}
                </button>
                {open ? (
                  <div
                    id={menuId}
                    className="node-add-menu-popover"
                    role="group"
                    aria-labelledby={triggerId}
                  >
                    {items.map((definition) => (
                      <button
                        key={definition.type}
                        type="button"
                        className="node-add-menu-item"
                        onClick={() => handleAddNode(definition.type)}
                      >
                        {definition.label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
        {pending ? (
          <>
            <span role="status" className="connection-hint">
              Connecting from {pending.nodeId} ({pending.portId}) — click an input port.
            </span>
            <button type="button" onClick={() => setPending(null)}>
              Cancel connection
            </button>
          </>
        ) : null}
        {selectedConnectionExists ? (
          <button type="button" onClick={handleRemoveSelectedConnection}>
            Remove selected connection
          </button>
        ) : null}
        <div className="toolbar-group" role="group" aria-label="Canvas controls">
          <button
            type="button"
            className="tool-toggle"
            aria-pressed={tool === 'pan'}
            onClick={() => setTool((current) => (current === 'pan' ? 'edit' : 'pan'))}
          >
            Pan tool
          </button>
          <button
            type="button"
            className="tool-toggle"
            aria-pressed={tool === 'zoom'}
            onClick={() => setTool((current) => (current === 'zoom' ? 'edit' : 'zoom'))}
          >
            Zoom tool
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            disabled={viewport.zoom >= MAX_ZOOM}
            onClick={() => handleZoomStep(ZOOM_STEP)}
          >
            Zoom in
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            disabled={viewport.zoom <= MIN_ZOOM}
            onClick={() => handleZoomStep(1 / ZOOM_STEP)}
          >
            Zoom out
          </button>
          <button type="button" onClick={handleResetView}>
            Reset view
          </button>
        </div>
      </div>

      {message ? (
        <p role="alert" className="error">
          {message}
        </p>
      ) : null}

      <div
        ref={canvasRef}
        tabIndex={0}
        aria-label="Node canvas"
        className={`graph-canvas${tool === 'pan' ? ' tool-pan' : ''}${
          tool === 'zoom' ? ' tool-zoom' : ''
        }${portDrag ? ' connection-dragging' : ''}${
          portDrag?.targetError ? ' connection-drop-forbidden' : ''
        }`}
        data-connection-drag={portDrag ? 'active' : undefined}
        onMouseDownCapture={handleCanvasMouseDownCapture}
        onClickCapture={handleCanvasClickCapture}
        onContextMenu={(event) => event.preventDefault()}
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) {
            onSelectNode(null)
            setSelectedConnectionId(null)
          }
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            setSelectedConnectionId(null)
          }
        }}
      >
        <div
          className="graph-world"
          style={{
            transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
          }}
        >
        <svg className="graph-wires" width="1800" height="1200" aria-hidden="true">
          {wires.map((wire) => {
            const selected = selectedConnectionId === wire.id
            return (
              <g
                key={wire.id}
                className={`wire-group${selected ? ' selected' : ''}`}
                data-connection-id={wire.id}
                data-selected={selected ? 'true' : undefined}
              >
                <path
                  className="wire-hit"
                  d={wire.d}
                  data-connection-id={wire.id}
                  onClick={(event) => {
                    event.stopPropagation()
                    setSelectedConnectionId(wire.id)
                  }}
                />
                <path
                  className={`wire${selected ? ' selected' : ''}`}
                  d={wire.d}
                  data-connection-id={wire.id}
                  data-selected={selected ? 'true' : undefined}
                />
              </g>
            )
          })}
          {pendingWire ? (
            <path
              className={`wire wire-pending${pendingWire.forbidden ? ' forbidden' : ''}`}
              d={pendingWire.d}
              data-pending-wire="true"
            />
          ) : null}
          {pendingWire?.forbidden ? (
            <text
              className="wire-blocked-icon"
              x={pendingWire.freePoint.x + 4}
              y={pendingWire.freePoint.y - 4}
              aria-hidden="true"
            >
              ⊘
            </text>
          ) : null}
        </svg>
        {project.nodes.map((node) => {
          const position = positions.get(node.id) ?? { x: node.x, y: node.y }
          const definition = getNodeDefinition(node.type)
          if (!definition) {
            return (
              <div
                key={node.id}
                className="node-card node-unknown"
                data-node-id={node.id}
                data-node-type={node.type}
                style={{ left: position.x, top: position.y, width: NODE_WIDTH }}
              >
                <div className="node-header">
                  <span className="node-title">Unknown: {node.type}</span>
                  <button
                    type="button"
                    className="node-delete"
                    aria-label={`Delete ${node.id}`}
                    onClick={() => handleDelete(node.id)}
                  >
                    ×
                  </button>
                </div>
              </div>
            )
          }
          const draggedPortKey =
            portDrag && portDrag.start.nodeId === node.id
              ? `${portDrag.start.direction === 'input' ? 'in' : 'out'}:${portDrag.start.portId}`
              : null
          const dragTargetPort =
            portDrag?.target && portDrag.target.nodeId === node.id
              ? {
                  portId: portDrag.target.portId,
                  direction: portDrag.target.direction,
                  valid: !portDrag.targetError,
                }
              : null
          return (
            <NodeCard
              key={node.id}
              node={node}
              definition={definition}
              x={position.x}
              y={position.y}
              selected={selectedNodeId === node.id}
              pendingPortId={
                pending?.nodeId === node.id ? `out:${pending.portId}` : null
              }
              draggedPortKey={draggedPortKey}
              dragTargetPort={dragTargetPort}
              onSelect={() => onSelectNode(node.id)}
              onStartDrag={(event) => handleStartDrag(node.id, event)}
              onDelete={() => handleDelete(node.id)}
              onParamChange={(key, value) => handleParamChange(node.id, key, value)}
              onPortClick={(portId, direction) => handlePortClick(node.id, portId, direction)}
              onPortMouseDown={(portId, direction, event) =>
                handlePortMouseDown(node.id, portId, direction, event)
              }
              activeParamKey={
                activeAction?.nodeId === node.id ? activeAction.paramKey : null
              }
              onParamAction={(paramKey) => {
                void handleParamAction(node.id, paramKey)
              }}
              preview={previewStates.get(node.id) ?? null}
              collapsed={collapsedNodeIds.has(node.id)}
              onToggleCollapsed={() => handleToggleCollapsed(node.id)}
            />
          )
        })}
        </div>
      </div>
    </div>
  )
}
