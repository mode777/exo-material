import { expect, test } from '@playwright/test'
import { harnessState, INVALID_FIXTURE_PATH, VALID_FIXTURE_PATH } from './helpers'

test('harness host page loads with both checked-in fixtures seeded', async ({ page }) => {
  await page.goto('/')
  const state = await harnessState(page)

  expect(state.harnessOrigin).toBe('http://127.0.0.1:4173')
  expect(state.pluginOrigin).toBe('http://127.0.0.1:4174')
  expect(state.workspace.files.map((file) => file.path)).toEqual(
    expect.arrayContaining([INVALID_FIXTURE_PATH, VALID_FIXTURE_PATH]),
  )

  const valid = state.workspace.files.find((file) => file.path === VALID_FIXTURE_PATH)
  expect(valid?.text).toContain('"schemaVersion": 1')
  expect(valid?.text).toContain('"type": "noise"')
  expect(valid?.text).toContain('"portId": "baseColor"')

  const invalid = state.workspace.files.find((file) => file.path === INVALID_FIXTURE_PATH)
  expect(invalid?.text).toContain('"type": "material-output"')
})
