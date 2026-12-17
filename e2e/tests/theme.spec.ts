import { expect, test } from '@playwright/test'
import {
  openEditor,
  waitForEditorReady,
  waitForPanelReady,
  waitForSubscriptions,
} from './helpers'

test('editor and panel frames apply dark, light, and high-contrast theme updates', async ({
  page,
}) => {
  await page.goto('/')
  await openEditor(page)
  await waitForEditorReady(page)
  await waitForPanelReady(page)
  await waitForSubscriptions(page, ['theme/changed'], ['theme/changed'])

  const editor = page.frames().find((frame) => frame.url().includes('/exo-material/editor.html'))
  const panel = page.frames().find((frame) => frame.url().includes('/exo-material/panel.html'))
  if (!editor || !panel) throw new Error('Editor and panel frames are required.')

  const readThemes = async () => ({
    editor: await editor.evaluate(() => ({
      theme: document.documentElement.dataset.theme ?? null,
      materialTheme: document.documentElement.dataset.materialTheme ?? null,
    })),
    panel: await panel.evaluate(() => ({
      theme: document.documentElement.dataset.theme ?? null,
      materialTheme: document.documentElement.dataset.materialTheme ?? null,
    })),
  })

  await expect.poll(async () => (await readThemes()).editor).toEqual({
    theme: 'dark',
    materialTheme: 'dark',
  })
  await expect.poll(async () => (await readThemes()).panel).toEqual({
    theme: 'dark',
    materialTheme: 'dark',
  })

  for (const theme of ['light', 'dark', 'high-contrast'] as const) {
    await page.evaluate((nextTheme) => {
      const api = (
        window as unknown as {
          __exoHarness: { setTheme: (theme: 'dark' | 'light' | 'high-contrast') => void }
        }
      ).__exoHarness
      api.setTheme(nextTheme)
    }, theme)
    await expect.poll(async () => (await readThemes()).editor).toEqual({
      theme,
      materialTheme: theme,
    })
    await expect.poll(async () => (await readThemes()).panel).toEqual({
      theme,
      materialTheme: theme,
    })
  }
})
