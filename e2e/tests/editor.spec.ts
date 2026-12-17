import { expect, test } from '@playwright/test'
import {
  editorFrame,
  harnessState,
  openEditor,
  VALID_FIXTURE_PATH,
  waitForEditorReady,
} from './helpers'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
})

test('opens the valid fixture project and renders its graph without an application header', async ({
  page,
}) => {
  const instanceId = await openEditor(page)
  const editor = await waitForEditorReady(page)

  await expect(editor.locator('[data-node-id="noise-1"]')).toBeVisible()
  await expect(editor.locator('[data-node-id="ramp-1"]')).toBeVisible()
  await expect(editor.locator('[data-node-id="output-1"]')).toBeVisible()
  await expect(editor.locator('g[data-connection-id="connection-2"]')).toBeVisible()

  expect(await editor.locator('header, h1, .app-header, .sidebar-app').count()).toBe(0)

  await expect
    .poll(async () => {
      const state = await harnessState(page)
      const item = state.editors.find((entry) => entry.instanceId === instanceId)
      return item ? item.handshakeComplete && item.initialized : false
    })
    .toBe(true)

  const frameUrls = page.frames().map((frame) => frame.url())
  expect(
    frameUrls.some((url) => url.startsWith('http://127.0.0.1:4174/exo-material/editor.html#')),
  ).toBe(true)
})

test('adds a node, reports dirty, saves through the host, and keeps dirty after failed save', async ({
  page,
}) => {
  const instanceId = await openEditor(page)
  const editor = await waitForEditorReady(page)

  await editor.getByRole('button', { name: 'Generator', exact: true }).click()
  await editor.getByRole('button', { name: 'Voronoi', exact: true }).click()
  await expect(editor.locator('[data-node-type="voronoi"]')).toBeVisible()

  const editorState = async () => {
    const state = await harnessState(page)
    return state.editors.find((entry) => entry.instanceId === instanceId)
  }
  await expect.poll(async () => (await editorState())?.dirty).toBe(true)

  const beforeSave = await harnessState(page)
  const versionBefore = beforeSave.workspace.files.find(
    (file) => file.path === VALID_FIXTURE_PATH,
  )?.version

  await page.evaluate((id) => {
    const api = (
      window as unknown as {
        __exoHarness: { requestSave: (instanceId: string) => string }
      }
    ).__exoHarness
    api.requestSave(id)
  }, instanceId)

  await expect.poll(async () => (await editorState())?.lastSaveResult?.ok ?? null).toBe(true)
  await expect.poll(async () => (await editorState())?.dirty).toBe(false)

  const afterSave = await harnessState(page)
  const savedFile = afterSave.workspace.files.find((file) => file.path === VALID_FIXTURE_PATH)
  expect(savedFile?.version).not.toBe(versionBefore)
  expect(savedFile?.text).toContain('"type": "voronoi"')

  await editor.getByRole('button', { name: 'Generator', exact: true }).click()
  await editor.getByRole('button', { name: 'Gradient', exact: true }).click()
  await expect(editor.locator('[data-node-type="gradient"]')).toBeVisible()
  await expect.poll(async () => (await editorState())?.dirty).toBe(true)

  await page.evaluate(() => {
    const api = (
      window as unknown as {
        __exoHarness: { failNextSave: (code: string, message?: string) => void }
      }
    ).__exoHarness
    api.failNextSave('conflict')
  })
  await page.evaluate((id) => {
    const api = (
      window as unknown as {
        __exoHarness: { requestSave: (instanceId: string) => string }
      }
    ).__exoHarness
    api.requestSave(id)
  }, instanceId)

  await expect.poll(async () => (await editorState())?.lastSaveResult?.ok ?? null).toBe(false)
  const afterFailure = await harnessState(page)
  const failedEditor = afterFailure.editors.find((entry) => entry.instanceId === instanceId)
  expect(failedEditor?.dirty).toBe(true)
  expect(failedEditor?.lastSaveResult).toMatchObject({ ok: false, code: 'conflict' })

  const failedFile = afterFailure.workspace.files.find(
    (file) => file.path === VALID_FIXTURE_PATH,
  )
  expect(failedFile?.text).toBe(savedFile?.text)
  expect(failedFile?.version).toBe(savedFile?.version)

  await expect(editor.getByText(/Save failed \(conflict\)/)).toBeVisible()
  await expect(editorFrame(page).locator('[data-node-type="gradient"]')).toBeVisible()
})
