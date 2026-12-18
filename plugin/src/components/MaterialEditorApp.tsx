import { useEffect, useMemo, useRef, useState } from 'react'
import { parseProjectText, serializeProject, updateExportSettings } from '../graph/project'
import type { MaterialProject } from '../graph/types'
import type { EditorPanelClient, EditorPanelSyncResult } from '../panelBridge'
import { useEditorPanelAutoShow, useEditorPanelSync } from '../panelBridge'
import type { MaterialEditorSession, SessionState } from '../session'
import type { PreviewWorkspaceReader } from '../webgpu/workspaceSources'
import { GraphEditor } from './GraphEditor'

interface MaterialEditorAppProps {
  session?: MaterialEditorSession
  bootError?: string | null
  editor?: EditorPanelClient | null
}

function useSessionState(session: MaterialEditorSession): SessionState {
  const [state, setState] = useState(() => session.getState())
  useEffect(() => {
    setState(session.getState())
    return session.subscribe(() => setState(session.getState()))
  }, [session])
  return state
}

export function MaterialEditorApp({ session, bootError, editor }: MaterialEditorAppProps) {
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
  return <MaterialEditor session={session} editor={editor} />
}

function MaterialEditor({
  session,
  editor,
}: {
  session: MaterialEditorSession
  editor?: EditorPanelClient | null
}) {
  const state = useSessionState(session)
  const [project, setProject] = useState<MaterialProject | null>(null)
  const [parseError, setParseError] = useState<string | null>(null)
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null)
  const lastSerialized = useRef<string | null>(null)
  const projectRef = useRef<MaterialProject | null>(null)
  const stateRef = useRef(state)
  projectRef.current = project
  stateRef.current = state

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

  useEffect(() => {
    if (state.status === 'disposed') return
    if (!editor || typeof editor.requestSave !== 'function') return
    const requestSave = editor.requestSave
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!event.ctrlKey && !event.metaKey) return
      if (event.altKey || event.shiftKey) return
      if (event.key.toLowerCase() !== 's') return
      event.preventDefault()
      requestSave.call(editor)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [editor, state.status])

  const updateProject = (next: MaterialProject) => {
    const text = serializeProject(next)
    lastSerialized.current = text
    setProjectAndSession(next, text)
  }

  const setProjectAndSession = (next: MaterialProject, text: string) => {
    projectRef.current = next
    setProject(next)
    session.setContent(text)
  }

  const applyExportSettingsFromPanel = (patch: Parameters<typeof updateExportSettings>[1]) => {
    const current = projectRef.current
    if (!current) return null
    const next = updateExportSettings(current, patch)
    const text = serializeProject(next)
    lastSerialized.current = text
    setProjectAndSession(next, text)
    return { path: stateRef.current.path, content: text }
  }

  const panelEnabled = state.status !== 'loading' && state.status !== 'disposed'
  const panelSync: EditorPanelSyncResult = useEditorPanelSync({
    editor,
    path: state.path,
    content: state.content,
    enabled: panelEnabled,
    applyExportSettings: applyExportSettingsFromPanel,
  })
  const panelAutoShow = useEditorPanelAutoShow({
    editor,
    path: state.path,
    enabled: panelEnabled,
  })

  const actionServices = useMemo(() => session.getParamActionServices(), [session])
  const workspace = useMemo<PreviewWorkspaceReader>(
    () => ({
      readText: (path) => session.readTextFile(path),
      readBinary: (path) => session.readBinaryFile(path),
    }),
    [session],
  )
  const disabled = state.status === 'disposed'

  return (
    <main className="app">
      {panelAutoShow.statusError ? (
        <p role="alert" className="error">
          {panelAutoShow.statusError}
        </p>
      ) : null}
      {panelSync.statusError ? (
        <p role="alert" className="error">
          {panelSync.statusError}
        </p>
      ) : null}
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
        <div className="editor-frame">
          <GraphEditor
            project={project}
            onChange={updateProject}
            selectedNodeId={selectedNodeId}
            onSelectNode={setSelectedNodeId}
            actionServices={actionServices}
            workspace={workspace}
          />
        </div>
      ) : parseError === null && state.status === 'ready' ? (
        <p className="hint">Loading material project…</p>
      ) : null}

      {disabled ? <p className="hint">Editor closed.</p> : null}
    </main>
  )
}
