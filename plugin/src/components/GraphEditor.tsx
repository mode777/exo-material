import { useRef, useState } from 'react'
import { NODE_DEFINITIONS, getNodeDefinition } from '../graph/catalog'
import { addConnection, addNode, moveNode, removeNode, updateNodeParams } from '../graph/project'
import type { MaterialProject, ParamValue, PortRef } from '../graph/types'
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
    const curve = Math.max(40, Math.abs(tx - sx) / 2)
    wires.push({
      id: connection.id,
      d: `M ${sx} ${sy} C ${sx + curve} ${sy}, ${tx - curve} ${ty}, ${tx} ${ty}`,
    })
  }
  return wires
}

export function GraphEditor({
  project,
  onChange,
  selectedNodeId,
  onSelectNode,
  pickMaterialFolder,
}: GraphEditorProps) {
  const [nodeType, setNodeType] = useState('noise')
  const [pending, setPending] = useState<PortRef | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [pickingNodeId, setPickingNodeId] = useState<string | null>(null)
  const pickingRef = useRef<string | null>(null)
  const [dragPosition, setDragPosition] = useState<{ nodeId: string; x: number; y: number } | null>(
    null,
  )
  const dragRef = useRef<DragState | null>(null)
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

  const handleAddNode = () => {
    setMessage(null)
    onChange(addNode(project, nodeType))
  }

  const handlePortClick = (nodeId: string, portId: string, direction: 'input' | 'output') => {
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
        <label className="toolbar-field">
          <span>Add node</span>
          <select
            aria-label="Node type to add"
            value={nodeType}
            onChange={(event) => setNodeType(event.target.value)}
          >
            {NODE_DEFINITIONS.map((definition) => (
              <option key={definition.type} value={definition.type}>
                {definition.label} ({definition.category})
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="button-primary" onClick={handleAddNode}>
          Add node
        </button>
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
      </div>

      {message ? (
        <p role="alert" className="error">
          {message}
        </p>
      ) : null}

      <div
        className="graph-canvas"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onSelectNode(null)
        }}
      >
        <svg className="graph-wires" width="1800" height="1200" aria-hidden="true">
          {wires.map((wire) => (
            <path key={wire.id} className="wire" d={wire.d} data-connection-id={wire.id} />
          ))}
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
              onSelect={() => onSelectNode(node.id)}
              onStartDrag={(event) => handleStartDrag(node.id, event)}
              onDelete={() => handleDelete(node.id)}
              onParamChange={(key, value) => handleParamChange(node.id, key, value)}
              onPortClick={(portId, direction) => handlePortClick(node.id, portId, direction)}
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
