import { useEffect, useMemo, useRef, useState } from 'react'
import type { PanelBridge, MaterialStateSnapshot, ActiveEditorInfo } from '../panelBridge'
import { parseProjectText } from '../graph/project'
import { validateProject } from '../graph/validate'
import { ExportPanel } from './ExportPanel'
import { ExportSettingsPanel } from './ExportSettingsPanel'
import { MapPreviewPanel } from './MapPreviewPanel'
import { PbrSpherePanel } from './PbrSpherePanel'
import { ValidationPanel } from './ValidationPanel'

export function MaterialSidebarApp({ bridge }: { bridge: PanelBridge }) {
  const [active, setActive] = useState<ActiveEditorInfo | null>(() => bridge.getActiveEditor())
  const [snapshot, setSnapshot] = useState<MaterialStateSnapshot | null>(null)
  const [bridgeError, setBridgeError] = useState<string | null>(() => bridge.getError())
  const activeRef = useRef<ActiveEditorInfo | null>(active)
  const lastRevision = useRef<Map<string, number>>(new Map())
  activeRef.current = active

  useEffect(() => {
    const detachActive = bridge.subscribeActiveEditor((next) => {
      activeRef.current = next
      setActive(next)
      setSnapshot(null)
      if (next) bridge.requestState(next.instanceId)
    })
    const detachState = bridge.subscribeState((next) => {
      const current = activeRef.current
      if (!current || next.instanceId !== current.instanceId) return
      const previous = lastRevision.current.get(next.instanceId) ?? -1
      if (next.revision < previous) return
      lastRevision.current.set(next.instanceId, next.revision)
      setSnapshot(next)
    })
    const detachError = bridge.subscribeError((message) => setBridgeError(message))
    setBridgeError(bridge.getError())
    const initial = activeRef.current
    if (initial) bridge.requestState(initial.instanceId)
    return () => {
      detachActive()
      detachState()
      detachError()
    }
  }, [bridge])

  const parsed = useMemo(() => (snapshot ? parseProjectText(snapshot.content) : null), [snapshot])
  const project = parsed?.ok ? parsed.project : null
  const parseError = parsed && !parsed.ok ? parsed.error : null
  const validationIssues = useMemo(
    () => (project ? validateProject(project) : []),
    [project],
  )
  const projectPath = snapshot?.path ?? active?.path ?? ''

  return (
    <main className="app sidebar-app">
      <header className="app-header">
        <div>
          <h1>Material</h1>
          {active ? (
            <p className="file-path" title={projectPath}>
              {projectPath}
            </p>
          ) : null}
        </div>
      </header>

      {bridgeError ? (
        <p role="alert" className="error">
          {bridgeError}
        </p>
      ) : null}

      {!active ? (
        <p className="hint" role="status">
          No active material editor. Open or focus a material project to preview and export it.
        </p>
      ) : (
        <>
          {!snapshot && !parseError ? (
            <p className="hint">Waiting for the active material editor state…</p>
          ) : null}
          {parseError ? (
            <p role="alert" className="error">
              {parseError}
            </p>
          ) : null}
          {project ? (
            <>
              <MapPreviewPanel project={project} workspace={bridge.workspace} />
              <PbrSpherePanel project={project} workspace={bridge.workspace} />
              <ValidationPanel issues={validationIssues} />
              <ExportSettingsPanel
                settings={project.exportSettings}
                onChange={(patch) => bridge.sendExportSettings(active.instanceId, patch)}
              />
              <ExportPanel
                project={project}
                projectPath={projectPath}
                workspace={bridge.workspace}
                writer={bridge.writer}
              />
            </>
          ) : null}
        </>
      )}
    </main>
  )
}
