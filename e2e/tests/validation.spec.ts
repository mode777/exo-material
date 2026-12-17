import { expect, test } from '@playwright/test'
import {
  harnessState,
  INVALID_FIXTURE_PATH,
  openEditor,
  waitForEditorReady,
  waitForPanelReady,
} from './helpers'

test('shows the missing required input issue and clears after a valid editor edit', async ({
  page,
}) => {
  await page.goto('/')
  const instanceId = await openEditor(page, INVALID_FIXTURE_PATH)
  const editor = await waitForEditorReady(page)
  const panel = await waitForPanelReady(page)

  const validation = panel.locator('section[aria-label="Graph validation"]')
  const issue = validation.locator('li[data-code="missing-required-input"]')
  await expect(issue).toBeVisible()
  await expect(issue).toContainText(
    'Required input "Base Color / Diffuse" on node "output-1" (Material Output) is not connected.',
  )

  await editor.getByRole('button', { name: 'ramp-1 output out', exact: true }).click()
  await editor.getByRole('button', { name: 'output-1 input baseColor', exact: true }).click()

  await expect(validation.getByText('No graph issues.')).toBeVisible()
  await expect(validation.locator('li[data-code]')).toHaveCount(0)

  await expect.poll(async () => {
    const state = await harnessState(page)
    return state.editors.find((entry) => entry.instanceId === instanceId)?.dirty
  }).toBe(true)
})
