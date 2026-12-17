import type { ShellErrorCode, ThemeName } from '@exo/plugin-sdk'
import invalidFixture from '../fixtures/workspace/invalid.material.json?raw'
import validFixture from '../fixtures/workspace/valid.material.json?raw'
import { FakeShell } from './fakeShell'

const PLUGIN_ORIGIN = 'http://127.0.0.1:4174'

const frames = document.getElementById('frames')
if (!frames) throw new Error('The harness host page has no #frames container.')

const shell = new FakeShell({
  host: frames,
  harnessOrigin: window.location.origin,
  pluginOrigin: PLUGIN_ORIGIN,
  fixtures: { valid: validFixture, invalid: invalidFixture },
})

const api = {
  reset: () => shell.reset(),
  connectRegistration: () => shell.connectRegistration(),
  openEditor: (path: string, options?: { active?: boolean }) => shell.openEditor(path, options),
  closeEditor: (instanceId: string) => shell.closeEditor(instanceId),
  showPanel: () => shell.showPanel(),
  hidePanel: () => shell.hidePanel(),
  setActiveEditor: (instanceId: string | null) => shell.setActiveEditor(instanceId),
  requestSave: (instanceId: string) => shell.requestSave(instanceId),
  failNextSave: (code?: ShellErrorCode, message?: string) => shell.failNextSave(code, message),
  setTheme: (theme: ThemeName) => shell.setTheme(theme),
  fileChanged: (
    path: string,
    kind?: 'created' | 'changed' | 'deleted' | 'renamed',
    version?: string,
  ) => shell.fileChanged(path, kind, version),
  queueFileSelection: (paths: string | string[]) => shell.queueFileSelection(paths),
  readFile: (path: string) => shell.readFile(path),
  getState: () => shell.getState(),
}

;(window as unknown as { __exoHarness: typeof api }).__exoHarness = api
