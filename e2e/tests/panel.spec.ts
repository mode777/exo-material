import { expect, test } from '@playwright/test'
import {
  expectHarnessState,
  harnessState,
  INVALID_FIXTURE_PATH,
  openEditor,
  VALID_FIXTURE_PATH,
  waitForEditorReady,
  waitForPanelReady,
} from './helpers'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test('renders panel sections, syncs live editor state, and omits diagnostics and duplicate sidebar', async ({
  page,
}) => {
  const instanceId = await openEditor(page)
  const editor = await waitForEditorReady(page)
  const panel = await waitForPanelReady(page)

  await expect(panel.locator('.file-path')).toHaveText(VALID_FIXTURE_PATH)

  await expectHarnessState(page, (state) => {
    if (!state.panel.mounted || !state.panel.visible) throw new Error('Panel is not visible.')
    if (state.panel.mode !== 'view') throw new Error('Panel is not in view mode.')
    if (!state.panel.handshakeComplete || !state.panel.initialized) {
      throw new Error('Panel handshake is incomplete.')
    }
    if (state.panel.initializedActiveEditor?.instanceId !== instanceId) {
      throw new Error('Panel did not initialize with the current active editor.')
    }
    if (!state.panel.snapshotReceived) {
      throw new Error('Panel did not receive the editor local state event.')
    }
    const editorState = state.editors.find((entry) => entry.instanceId === instanceId)
    if (!editorState?.handshakeComplete || !editorState.initialized) {
      throw new Error('Editor handshake is incomplete.')
    }
  })

  await expect(panel.locator('section[aria-label="Map preview"]')).toBeVisible()
  await expect(panel.locator('section[aria-label="PBR sphere preview"]')).toBeVisible()
  await expect(panel.locator('section[aria-label="Graph validation"]')).toBeVisible()
  await expect(panel.locator('section[aria-label="Export settings"]')).toBeVisible()
  await expect(panel.locator('section[aria-label="Export maps"]')).toBeVisible()
  await expect(panel.getByText('No graph issues.')).toBeVisible()

  expect(
    await panel
      .locator(
        'section[aria-label="WebGPU status"], canvas[aria-label="WebGPU clear probe canvas"]',
      )
      .count(),
  ).toBe(0)
  expect(await panel.getByText('Connections', { exact: true }).count()).toBe(0)
  expect(await panel.getByRole('button', { name: /Remove connection/ }).count()).toBe(0)

  expect(await editor.locator('.sidebar-app').count()).toBe(0)
  expect(await editor.locator('section[aria-label="Map preview"]').count()).toBe(0)
  expect(await editor.locator('h1').count()).toBe(0)

  await editor.getByRole('button', { name: 'Filter', exact: true }).click()
  await editor.getByRole('button', { name: 'Blur', exact: true }).click()
  await expect(editor.locator('[data-node-type="blur"]')).toBeVisible()

  const validation = panel.locator('section[aria-label="Graph validation"]')
  await expect(
    validation.locator('li[data-code="missing-required-input"]'),
  ).toContainText('Blur')
  await expect.poll(async () => {
    const state = await harnessState(page)
    return state.editors.find((entry) => entry.instanceId === instanceId)?.dirty
  }).toBe(true)
})

test('panel export-settings changes mark the editor dirty through the normal edit path', async ({
  page,
}) => {
  const instanceId = await openEditor(page)
  await waitForEditorReady(page)
  const panel = await waitForPanelReady(page)

  const resolution = panel.getByLabel('Export resolution')
  await expect(resolution).toHaveValue('1k')
  await resolution.selectOption('4k')
  await expect(resolution).toHaveValue('4k')

  await expect.poll(async () => {
    const state = await harnessState(page)
    return state.editors.find((entry) => entry.instanceId === instanceId)?.dirty
  }).toBe(true)

  const pending = await harnessState(page)
  const pendingFile = pending.workspace.files.find(
    (file) => file.path === VALID_FIXTURE_PATH,
  )
  expect(pendingFile?.text).toContain('"resolution": "1k"')

  await page.evaluate((id) => {
    const api = (
      window as unknown as {
        __exoHarness: { requestSave: (instanceId: string) => string }
      }
    ).__exoHarness
    api.requestSave(id)
  }, instanceId)

  await expect.poll(async () => {
    const state = await harnessState(page)
    const item = state.editors.find((entry) => entry.instanceId === instanceId)
    return item ? item.lastSaveResult?.ok && !item.dirty : false
  }).toBe(true)

  const saved = await harnessState(page)
  const savedFile = saved.workspace.files.find((file) => file.path === VALID_FIXTURE_PATH)
  expect(savedFile?.text).toContain('"resolution": "4k"')
})

test('follows active editor switches and renders the no-active-material-editor state', async ({
  page,
}) => {
  const firstInstance = await openEditor(page)
  await waitForEditorReady(page)
  const panel = await waitForPanelReady(page)

  await expect(panel.locator('.file-path')).toHaveText(VALID_FIXTURE_PATH)

  const secondInstance = await openEditor(page, INVALID_FIXTURE_PATH)
  expect(secondInstance).not.toBe(firstInstance)
  await expect(panel.locator('.file-path')).toHaveText(INVALID_FIXTURE_PATH)

  const validation = panel.locator('section[aria-label="Graph validation"]')
  await expect(
    validation.locator('li[data-code="missing-required-input"]'),
  ).toContainText('Base Color / Diffuse')

  await page.evaluate((id) => {
    const api = (
      window as unknown as {
        __exoHarness: { setActiveEditor: (instanceId: string | null) => unknown }
      }
    ).__exoHarness
    api.setActiveEditor(id)
  }, firstInstance)
  await expect(panel.locator('.file-path')).toHaveText(VALID_FIXTURE_PATH)
  await expect(panel.getByText('No graph issues.')).toBeVisible()

  await page.evaluate(() => {
    const api = (
      window as unknown as {
        __exoHarness: { setActiveEditor: (instanceId: string | null) => unknown }
      }
    ).__exoHarness
    api.setActiveEditor(null)
  })

  await expect(panel.getByText(/No active material editor/)).toBeVisible()
  expect(await panel.locator('section[aria-label="Map preview"]').count()).toBe(0)
  expect(await panel.locator('section[aria-label="PBR sphere preview"]').count()).toBe(0)
  expect(await panel.locator('section[aria-label="Export settings"]').count()).toBe(0)
  expect(await panel.locator('section[aria-label="Export maps"]').count()).toBe(0)
  expect(await panel.getByRole('button', { name: 'Export maps' }).count()).toBe(0)
})
