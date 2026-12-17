import { expect, test } from '@playwright/test'

const PLUGIN_ORIGIN = 'http://127.0.0.1:4174'

test('plugin static server serves built pages and returns 404 for missing assets', async ({
  request,
}) => {
  for (const page of ['plugin.html', 'editor.html', 'panel.html']) {
    const response = await request.get(`${PLUGIN_ORIGIN}/exo-material/${page}`)
    expect(response.status(), page).toBe(200)
    expect(response.headers()['content-type'], page).toBe('text/html; charset=utf-8')
    expect(response.headers()['x-content-type-options']).toBe('nosniff')
  }

  const missing = await request.get(`${PLUGIN_ORIGIN}/exo-material/missing-asset.js`)
  expect(missing.status()).toBe(404)
  expect(missing.headers()['content-type']).toBe('text/plain; charset=utf-8')

  const outsideBase = await request.get(`${PLUGIN_ORIGIN}/not-the-plugin`)
  expect(outsideBase.status()).toBe(404)
})
