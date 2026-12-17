import { expect, type FrameLocator, type Page } from '@playwright/test'
import type { HarnessState } from '../harness/fakeShell'

export const VALID_FIXTURE_PATH = '/valid.material.json'
export const INVALID_FIXTURE_PATH = '/invalid.material.json'

export async function harnessState(page: Page): Promise<HarnessState> {
  return page.evaluate(() => {
    const api = (window as unknown as { __exoHarness: { getState: () => HarnessState } }).__exoHarness
    return api.getState()
  })
}

export async function expectHarnessState(
  page: Page,
  check: (state: HarnessState) => void | Promise<void>,
): Promise<HarnessState> {
  let latest: HarnessState | undefined
  await expect
    .poll(async () => {
      latest = await harnessState(page)
      try {
        await check(latest)
        return true
      } catch {
        return false
      }
    })
    .toBe(true)
  if (!latest) throw new Error('Harness state was not observed.')
  return latest
}

export async function openEditor(
  page: Page,
  path = VALID_FIXTURE_PATH,
  options?: { active?: boolean },
): Promise<string> {
  return page.evaluate(
    ({ targetPath, editorOptions }) => {
      const api = (
        window as unknown as {
          __exoHarness: {
            openEditor: (path: string, opts?: { active?: boolean }) => string
          }
        }
      ).__exoHarness
      return api.openEditor(targetPath, editorOptions)
    },
    { targetPath: path, editorOptions: options },
  )
}

export function editorFrame(page: Page): FrameLocator {
  return page.frameLocator('iframe[data-frame-kind="editor"]')
}

export function panelFrame(page: Page): FrameLocator {
  return page.frameLocator('iframe[data-frame-kind="panel"]')
}

export function registrationFrame(page: Page): FrameLocator {
  return page.frameLocator('iframe[data-frame-kind="register"]')
}

export async function waitForEditorReady(page: Page): Promise<FrameLocator> {
  const editor = editorFrame(page)
  await expect(editor.locator('[data-node-id]').first()).toBeVisible()
  return editor
}

export async function waitForPanelReady(page: Page): Promise<FrameLocator> {
  const panel = panelFrame(page)
  await expect(panel.locator('section[aria-label="Map preview"]')).toBeVisible()
  return panel
}

export async function waitForSubscriptions(
  page: Page,
  editorItems: readonly string[],
  panelItems: readonly string[],
): Promise<void> {
  await expectHarnessState(page, (state) => {
    const editor = state.editors.find((item) => item.active) ?? state.editors[0]
    if (!editor) throw new Error('No editor session is available.')
    for (const topic of editorItems) {
      if (!editor.subscriptions.includes(topic)) {
        throw new Error(`Editor did not subscribe to ${topic}.`)
      }
    }
    for (const topic of panelItems) {
      if (!state.panel.subscriptions.includes(topic)) {
        throw new Error(`Panel did not subscribe to ${topic}.`)
      }
    }
  })
}
