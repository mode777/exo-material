import { expect, test } from '@playwright/test'
import {
  harnessState,
  openEditor,
  VALID_FIXTURE_PATH,
  waitForEditorReady,
  waitForPanelReady,
} from './helpers'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    try {
      Object.defineProperty(Navigator.prototype, 'gpu', {
        configurable: true,
        get: () => undefined,
      })
    } catch {
      // Fall back to defining the property on the instance below.
    }
    try {
      Object.defineProperty(navigator, 'gpu', {
        configurable: true,
        value: undefined,
      })
    } catch {
      // Ignore environments where navigator.gpu cannot be redefined.
    }

    const originalGetContext = HTMLCanvasElement.prototype.getContext
    const requests: Array<{ contextType: string; label: string | null }> = []
    Object.defineProperty(window, '__canvasContextRequests', {
      configurable: true,
      value: requests,
    })
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      contextType: string,
      ...args: unknown[]
    ) {
      requests.push({
        contextType: String(contextType),
        label: this.getAttribute('aria-label'),
      })
      return (originalGetContext as (...params: unknown[]) => unknown).apply(this, [
        contextType,
        ...args,
      ])
    } as typeof HTMLCanvasElement.prototype.getContext
  })
  await page.goto('/')
})

test('shows actionable unsupported WebGPU errors without fallback or export writes', async ({
  page,
}) => {
  const instanceId = await openEditor(page)
  await waitForEditorReady(page)
  const panel = await waitForPanelReady(page)

  const panelPage = page.frames().find((frame) => frame.url().includes('/exo-material/panel.html'))
  expect(panelPage).toBeDefined()
  expect(
    await panelPage?.evaluate(() => {
      const navigatorWithGpu = navigator as Navigator & { gpu?: unknown }
      return navigatorWithGpu.gpu === undefined
    }),
  ).toBe(true)

  const mapSection = panel.locator('section[aria-label="Map preview"]')
  await expect(
    mapSection.locator('[role="alert"]').filter({ hasText: /WebGPU is not available/ }),
  ).toContainText(/does not fall back to WebGL/)

  const sphereSection = panel.locator('section[aria-label="PBR sphere preview"]')
  await expect(
    sphereSection.locator('[role="alert"]').filter({ hasText: /WebGPU is not available/ }),
  ).toContainText(/does not fall back to WebGL for map generation/)

  const fallbackRequests = await panelPage?.evaluate(() => {
    const requests = (
      window as unknown as {
        __canvasContextRequests: Array<{ contextType: string; label: string | null }>
      }
    ).__canvasContextRequests
    return requests.filter(
      (request) =>
        request.label === 'Selected map preview' &&
        (request.contextType.startsWith('webgl') || request.contextType === '2d'),
    )
  })
  expect(fallbackRequests).toEqual([])

  const before = await harnessState(page)
  const beforeFile = before.workspace.files.find((file) => file.path === VALID_FIXTURE_PATH)
  expect(beforeFile?.text).toBeDefined()

  const exportSection = panel.locator('section[aria-label="Export maps"]')
  const exportButton = exportSection.getByRole('button', { name: 'Export maps' })
  await exportButton.click()
  await expect(exportSection.locator('[role="alert"]')).toContainText(/WebGPU is not available/)
  await expect(exportSection.locator('[role="alert"]')).toContainText(
    /does not fall back to WebGL/,
  )
  await expect(exportButton).toBeEnabled()

  const after = await harnessState(page)
  const afterFile = after.workspace.files.find((file) => file.path === VALID_FIXTURE_PATH)
  expect(afterFile?.text).toBe(beforeFile?.text)
  expect(afterFile?.version).toBe(beforeFile?.version)
  expect(after.workspace.files.map((file) => file.path)).toEqual(
    before.workspace.files.map((file) => file.path),
  )
  expect(after.workspace.directories).toEqual(before.workspace.directories)
  const editorState = after.editors.find((entry) => entry.instanceId === instanceId)
  expect(editorState?.dirty).toBe(false)
})
