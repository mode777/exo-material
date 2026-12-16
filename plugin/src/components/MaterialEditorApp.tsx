import { useEffect, useMemo, useRef, useState } from 'react'
import { validateProject } from '../graph/validate'
import {
  parseProjectText,
  removeConnection,
  serializeProject,
  updateExportSettings,
} from '../graph/project'
import type { ExportWorkspaceWriter } from '../export/exportMaterial'
import type { MaterialProject } from '../graph/types'
import type { MaterialEditorSession, SessionState } from '../session'
import type { PreviewWorkspaceReader } from '../webgpu/workspaceSources'
import { ExportPanel } from './ExportPanel'
import { ExportSettingsPanel } from './ExportSettingsPanel'
import { GraphEditor } from './GraphEditor'
import { MapPreviewPanel } from './MapPreviewPanel'
import { PbrSpherePanel } from './PbrSpherePanel'
import { ValidationPanel } from './ValidationPanel'
import { WebGpuProbe } from './WebGpuProbe'

interface MaterialEditorAppProps {
  session?: MaterialEditorSession
  bootError?: string | null
}

function useSessionState(session: MaterialEditorSession): SessionState {
  const [state, setState] = useState(() => session.getState())
  useEffect(() => {
    setState(session.getState())
    return session.subscribe(() => setState(session.getState()))
  }, [session])
  return state
}

export function MaterialEditorApp({ session, bootError }: MaterialEditorAppProps) {
  if (bootError || !session) {
    return (
      <main className="app app-boot">
        <h1>Exo Material</h1>
        <p role="alert" className="error">
          {bootError ?? 'Material editor session is unavailable.'}
        </p>
      </main>
    )
  }
  return <MaterialEditor session={session} />
}

function MaterialEditor({ session }: { session: MaterialEditorSession }) {
  const state = useSessionState(session)
  const [project, setProject] = useState<MaterialProject | null>(null)
  const [parseError, setParseError] = useState<string | null>(null)
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const lastSerialized = useRef<string | null>(null)

  useEffect(() => {
    if (state.status === 'disposed') return
    if (lastSerialized.current === state.content) return
    const parsed = parseProjectText(state.content)
    if (parsed.ok) {
      setProject(parsed.project)
      setParseError(null)
    } else {
      setProject(null)
      setParseError(parsed.error)
    }
    lastSerialized.current = state.content
  }, [state.content, state.status])

  useEffect(() => {
    if (selectedNodeId && project && !project.nodes.some((node) => node.id === selectedNodeId)) {
      setSelectedNodeId(null)
    }
  }, [project, selectedNodeId])

  const validationIssues = useMemo(
    () => (project ? validateProject(project) : []),
    [project],
  )

  const workspace = useMemo<PreviewWorkspaceReader>(
    () => ({
      readText: (path) => session.readTextFile(path),
      readBinary: (path) => session.readBinaryFile(path),
    }),
    [session],
  )

  const exportWriter = useMemo<ExportWorkspaceWriter>(
    () => ({
      ensureDirectory: (path) => session.ensureWorkspaceDirectory(path),
      writeFile: (path, content) => session.writeWorkspaceFile(path, content),
    }),
    [session],
  )

  const pickMaterialFolder = useMemo(() => () => session.pickMaterialFolder(), [session])

  const updateProject = (next: MaterialProject) => {
    const text = serializeProject(next)
    lastSerialized.current = text
    setProject(next)
    session.setContent(text)
  }

  const disabled = state.status === 'disposed'

  return (
    <main className="app">
      <header className="app-header">
        <div>
          <h1>Exo Material</h1>
          <p className="file-path" title={state.path}>
            {state.path}
          </p>
        </div>
        <span className={state.dirty ? 'status-dirty' : 'status-saved'}>
          {state.dirty ? 'Unsaved changes' : 'Saved'}
        </span>
      </header>

      {state.status === 'loading' ? <p className="hint">Loading material project…</p> : null}
      {state.error ? (
        <p role="alert" className="error">
          {state.error}
        </p>
      ) : null}
      {state.notice ? (
        <p role="status" className="notice">
          {state.notice}
        </p>
      ) : null}

      {state.status === 'error' ? null : parseError ? (
        <p role="alert" className="error">
          {parseError}
        </p>
      ) : project && state.status !== 'loading' ? (
        <div className="editor-layout">
          <GraphEditor
            project={project}
            onChange={updateProject}
            selectedNodeId={selectedNodeId}
            onSelectNode={setSelectedNodeId}
            pickMaterialFolder={pickMaterialFolder}
          />
          <aside className="editor-sidebar">
            <MapPreviewPanel project={project} workspace={workspace} />
            <PbrSpherePanel project={project} workspace={workspace} />
            <ValidationPanel issues={validationIssues} />
            <section className="connections-panel" aria-label="Connections">
              <h2>Connections</h2>
              {project.connections.length === 0 ? (
                <p className="hint">No connections yet.</p>
              ) : (
                <ul className="connections-list">
                  {project.connections.map((connection) => (
                    <li key={connection.id}>
                      <code>
                        {connection.from.nodeId}.{connection.from.portId} → {connection.to.nodeId}.
                        {connection.to.portId}
                      </code>
                      <button
                        type="button"
                        aria-label={`Remove connection ${connection.id}`}
                        onClick={() => updateProject(removeConnection(project, connection.id))}
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <ExportSettingsPanel
              settings={project.exportSettings}
              onChange={(patch) => updateProject(updateExportSettings(project, patch))}
            />
            <ExportPanel
              project={project}
              projectPath={state.path}
              workspace={workspace}
              writer={exportWriter}
            />
            <WebGpuProbe />
          </aside>
        </div>
      ) : parseError === null && state.status === 'ready' ? (
        <p className="hint">Loading material project…</p>
      ) : null}

      {disabled ? <p className="hint">Editor closed.</p> : null}
    </main>
  )
}
