import type { MouseEvent as ReactMouseEvent } from 'react'
import type { GraphNode, NodeDefinition, ParamDefinition, ParamValue } from '../graph/types'
import { NODE_WIDTH } from './graphLayout'

interface NodeCardProps {
  node: GraphNode
  definition: NodeDefinition
  x: number
  y: number
  selected: boolean
  pendingPortId: string | null
  onSelect: () => void
  onStartDrag: (event: ReactMouseEvent<HTMLDivElement>) => void
  onDelete: () => void
  onParamChange: (key: string, value: ParamValue) => void
  onPortClick: (portId: string, direction: 'input' | 'output') => void
  pickingMaterial?: boolean
  onPickMaterial?: () => void
}

function ParamControl({
  node,
  param,
  onParamChange,
}: {
  node: GraphNode
  param: ParamDefinition
  onParamChange: (key: string, value: ParamValue) => void
}) {
  const value = node.params[param.key]

  if (param.type === 'number') {
    const numeric = typeof value === 'number' ? value : param.defaultValue
    return (
      <input
        type="number"
        value={numeric}
        min={param.min}
        max={param.max}
        step={param.step}
        onChange={(event) => {
          const next = Number(event.target.value)
          if (event.target.value !== '' && Number.isFinite(next)) onParamChange(param.key, next)
        }}
      />
    )
  }
  if (param.type === 'select') {
    const selected = typeof value === 'string' ? value : param.defaultValue
    return (
      <select value={selected} onChange={(event) => onParamChange(param.key, event.target.value)}>
        {param.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    )
  }
  if (param.type === 'color') {
    const selected = typeof value === 'string' ? value : param.defaultValue
    return (
      <input
        type="color"
        value={selected}
        onChange={(event) => onParamChange(param.key, event.target.value)}
      />
    )
  }
  const text = typeof value === 'string' ? value : param.defaultValue
  return (
    <input type="text" value={text} onChange={(event) => onParamChange(param.key, event.target.value)} />
  )
}

export function NodeCard({
  node,
  definition,
  x,
  y,
  selected,
  pendingPortId,
  onSelect,
  onStartDrag,
  onDelete,
  onParamChange,
  onPortClick,
  pickingMaterial = false,
  onPickMaterial,
}: NodeCardProps) {
  return (
    <div
      className={`node-card${selected ? ' selected' : ''}`}
      data-node-id={node.id}
      data-node-type={node.type}
      style={{ left: x, top: y, width: NODE_WIDTH }}
      onMouseDown={onSelect}
    >
      <div
        className="node-header"
        onMouseDown={(event) => {
          if (event.button !== 0) return
          onStartDrag(event)
        }}
        title="Drag to move node"
      >
        <span className="node-title">{definition.label}</span>
        <span className="node-id">{node.id}</span>
        <button
          type="button"
          className="node-delete"
          aria-label={`Delete ${node.id}`}
          onMouseDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation()
            onDelete()
          }}
        >
          ×
        </button>
      </div>

      <div className="node-ports">
        <div className="node-port-column">
          {definition.inputs.map((port) => (
            <button
              key={port.id}
              type="button"
              className={`port port-input${pendingPortId === `in:${port.id}` ? ' pending' : ''}`}
              aria-label={`${node.id} input ${port.id}`}
              onClick={(event) => {
                event.stopPropagation()
                onPortClick(port.id, 'input')
              }}
            >
              <span className={`port-dot kind-${port.kind}`} aria-hidden="true" />
              <span className="port-label">
                {port.label}
                {port.optional ? ' (optional)' : ''}
              </span>
            </button>
          ))}
        </div>
        <div className="node-port-column node-outputs">
          {definition.outputs.map((port) => (
            <button
              key={port.id}
              type="button"
              className={`port port-output${pendingPortId === `out:${port.id}` ? ' pending' : ''}`}
              aria-label={`${node.id} output ${port.id}`}
              onClick={(event) => {
                event.stopPropagation()
                onPortClick(port.id, 'output')
              }}
            >
              <span className="port-label">{port.label}</span>
              <span className={`port-dot kind-${port.kind}`} aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>

      {definition.params.length > 0 ? (
        <div className="node-params">
          {definition.params.map((param) => {
            const isMaterialFolder = node.type === 'material' && param.key === 'folder'
            return (
              <div key={param.key} className="node-param">
                <label className="node-param-label">
                  <span>{param.label}</span>
                  <ParamControl node={node} param={param} onParamChange={onParamChange} />
                </label>
                {isMaterialFolder ? (
                  <button
                    type="button"
                    className="node-param-picker"
                    disabled={pickingMaterial}
                    aria-busy={pickingMaterial}
                    onMouseDown={(event) => event.stopPropagation()}
                    onClick={(event) => {
                      event.stopPropagation()
                      onPickMaterial?.()
                    }}
                  >
                    Pick material…
                  </button>
                ) : null}
              </div>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
