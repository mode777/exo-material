import { useEffect, useState } from 'react'
import type { MaterialEditorSession, SessionState } from '../session'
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
  const disabled = state.status === 'disposed' || state.status === 'error'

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

      <section className="project-panel">
        <h2>Material project JSON</h2>
        <p className="hint">
          Temporary shell placeholder — the node editor replaces this panel in stage 02.
        </p>
        <textarea
          aria-label="Material project JSON"
          className="project-json"
          value={state.content}
          onChange={(event) => session.setContent(event.target.value)}
          spellCheck={false}
          disabled={disabled}
        />
      </section>

      <WebGpuProbe />
    </main>
  )
}
