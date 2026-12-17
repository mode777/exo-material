import { useEffect, useRef, useState } from 'react'
import type { MouseEvent as ReactMouseEvent } from 'react'
import { NODE_DEFINITIONS, getNodeDefinition } from '../graph/catalog'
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
import type { PickMaterialFolderResult } from '../materialPicker'
import { NODE_WIDTH, portCenterY } from './graphLayout'
import { NodeCard } from './NodeCard'

interface GraphEditorProps {
  project: MaterialProject
  onChange: (project: MaterialProject) => void
  selectedNodeId: string | null
  onSelectNode: (nodeId: string | null) => void
  pickMaterialFolder?: () => Promise<PickMaterialFolderResult>
}

type PortDirection = 'input' | 'output'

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
  { category: 'output', label: 'Output' },
]

function wirePath(fromX: number, fromY: number, toX: number, toY: number): string {
  const curve = Math.max(40, Math.abs(toX - fromX) / 2)
  return `M ${fromX} ${fromY} C ${fromX + curve} ${fromY}, ${toX - curve} ${toY}, ${toX} ${toY}`
}

function buildWires(
  project: MaterialProject,
  positions: Map<string, NodePosition>,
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
    const sx = sourcePosition.x + NODE_WIDTH
    const sy = sourcePosition.y + portCenterY(outputIndex)
    const tx = targetPosition.x
    const ty = targetPosition.y + portCenterY(inputIndex)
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
  return {
    x: ref.direction === 'input' ? position.x : position.x + NODE_WIDTH,
    y: position.y + portCenterY(index),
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

export function GraphEditor({
  project,
  onChange,
  selectedNodeId,
  onSelectNode,
  pickMaterialFolder,
}: GraphEditorProps) {
  const [openCategory, setOpenCategory] = useState<NodeCategory | null>(null)
  const addMenuRef = useRef<HTMLDivElement | null>(null)
  const addTriggerRefs = useRef<Partial<Record<NodeCategory, HTMLButtonElement | null>>>({})
  const [pending, setPending] = useState<PortRef | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [pickingNodeId, setPickingNodeId] = useState<string | null>(null)
  const pickingRef = useRef<string | null>(null)
  const [selectedConnectionId, setSelectedConnectionId] = useState<string | null>(null)
  const [portDrag, setPortDrag] = useState<ActivePortDrag | null>(null)
  const [dragPosition, setDragPosition] = useState<{ nodeId: string; x: number; y: number } | null>(
    null,
  )
  const dragRef = useRef<DragState | null>(null)
  const canvasRef = useRef<HTMLDivElement | null>(null)
  const portDragRef = useRef<PortDragTracking | null>(null)
  const portDragCleanupRef = useRef<(() => void) | null>(null)
  const suppressPortClickRef = useRef(false)
  const suppressClickTimerRef = useRef<number | null>(null)
  const projectRef = useRef(project)
  projectRef.current = project
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange

  const positions = new Map<string, NodePosition>()
  for (const node of project.nodes) {
    positions.set(node.id, {
      x: dragPosition?.nodeId === node.id ? dragPosition.x : node.x,
      y: dragPosition?.nodeId === node.id ? dragPosition.y : node.y,
    })
  }
  const wires = buildWires(project, positions)
  const selectedConnectionExists =
    selectedConnectionId !== null &&
    project.connections.some((connection) => connection.id === selectedConnectionId)

  let pendingWire: { d: string; forbidden: boolean; freePoint: { x: number; y: number } } | null =
    null
  if (portDrag) {
    const startAnchor = findPortAnchor(project, positions, portDrag.start)
    if (startAnchor) {
      const targetAnchor =
        portDrag.target && portDrag.target.direction !== portDrag.start.direction
          ? findPortAnchor(project, positions, portDrag.target)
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
      if (suppressClickTimerRef.current !== null) {
        window.clearTimeout(suppressClickTimerRef.current)
        suppressClickTimerRef.current = null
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
    return {
      x: clientX - rect.left + canvas.scrollLeft,
      y: clientY - rect.top + canvas.scrollTop,
    }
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
    setDragPosition({ nodeId, x: node.x, y: node.y })

    const handleMove = (moveEvent: MouseEvent) => {
      const drag = dragRef.current
      if (!drag) return
      setDragPosition({
        nodeId: drag.nodeId,
        x: drag.originX + moveEvent.clientX - drag.startX,
        y: drag.originY + moveEvent.clientY - drag.startY,
      })
    }
    const handleUp = (upEvent: MouseEvent) => {
      const drag = dragRef.current
      if (!drag) return
      const x = drag.originX + upEvent.clientX - drag.startX
      const y = drag.originY + upEvent.clientY - drag.startY
      dragRef.current = null
      window.removeEventListener('mousemove', handleMove)
      window.removeEventListener('mouseup', handleUp)
      setDragPosition(null)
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

  const handlePickMaterial = async (nodeId: string) => {
    if (!pickMaterialFolder || pickingRef.current !== null) return
    pickingRef.current = nodeId
    setPickingNodeId(nodeId)
    setMessage(null)
    try {
      const result = await pickMaterialFolder()
      if (!projectRef.current.nodes.some((node) => node.id === nodeId)) return
      if (result.status === 'selected') {
        onChangeRef.current(updateNodeParams(projectRef.current, nodeId, { folder: result.folder }))
      } else if (result.status === 'error') {
        setMessage(result.error)
      }
    } catch (error) {
      setMessage(
        `Could not pick a material folder: ${error instanceof Error ? error.message : String(error)}`,
      )
    } finally {
      pickingRef.current = null
      setPickingNodeId(null)
    }
  }

  return (
    <div className="graph-editor">
      <div className="graph-toolbar">
        <div ref={addMenuRef} className="node-add-menus">
          {ADD_NODE_CATEGORIES.map(({ category, label }) => {
            const open = openCategory === category
            const menuId = `node-add-menu-${category}`
            const triggerId = `${menuId}-trigger`
            const items = NODE_DEFINITIONS.filter(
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
      </div>

      {message ? (
        <p role="alert" className="error">
          {message}
        </p>
      ) : null}

      <div
        ref={canvasRef}
        className={`graph-canvas${portDrag ? ' connection-dragging' : ''}${
          portDrag?.targetError ? ' connection-drop-forbidden' : ''
        }`}
        data-connection-drag={portDrag ? 'active' : undefined}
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
              pickingMaterial={pickingNodeId === node.id}
              onPickMaterial={() => {
                void handlePickMaterial(node.id)
              }}
            />
          )
        })}
      </div>
    </div>
  )
}
