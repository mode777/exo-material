import { expect, test } from '@playwright/test'
import { harnessState, registrationFrame } from './helpers'

test('controller page completes registration and records its contributions', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => {
    const api = (
      window as unknown as {
        __exoHarness: { connectRegistration: () => string }
      }
    ).__exoHarness
    api.connectRegistration()
  })

  await expect
    .poll(async () => (await harnessState(page)).registrations.completed)
    .toBe(true)

  const state = await harnessState(page)
  expect(state.registrations.fileEditors).toEqual([
    {
      glob: '**/*.material.json',
      entry: 'editor.html',
      label: 'Material',
    },
  ])
  expect(state.registrations.panels).toEqual(['material-sidebar'])
  expect(state.registrations.ack).toMatchObject({
    accepted: ['**/*.material.json'],
    acceptedPanels: ['material-sidebar'],
    rejected: [],
  })

  const frame = registrationFrame(page)
  await expect(frame.locator('#observation')).toContainText('"mode": "register"')
  await expect(frame.locator('#observation')).toContainText('"phase": "complete"')
})
