import path from 'node:path'
import { defineConfig } from '@playwright/test'

const rootDir = __dirname

export default defineConfig({
  testDir: 'e2e/tests',
  outputDir: path.join(rootDir, 'node_modules/.playwright-results'),
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: 'list',
  timeout: 30_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: 'http://127.0.0.1:4173',
    headless: true,
    viewport: { width: 1600, height: 1000 },
    trace: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: { browserName: 'chromium' },
    },
  ],
  webServer: [
    {
      command: 'npx vite --config e2e/harness/vite.config.mts',
      url: 'http://127.0.0.1:4173',
      cwd: rootDir,
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
    {
      command: 'node e2e/server.mjs',
      url: 'http://127.0.0.1:4174/exo-material/plugin.html',
      cwd: rootDir,
      reuseExistingServer: !process.env.CI,
      timeout: 30_000,
      stdout: 'ignore',
      stderr: 'pipe',
    },
  ],
})
