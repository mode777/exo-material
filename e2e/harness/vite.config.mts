import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const harnessRoot = fileURLToPath(new URL('.', import.meta.url))
const repositoryRoot = fileURLToPath(new URL('../..', import.meta.url))

export default defineConfig({
  root: harnessRoot,
  base: '/',
  server: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
    fs: {
      allow: [repositoryRoot],
    },
  },
})
