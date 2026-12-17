import { readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import {
  validateNodeChunkBundle,
  type BundleChunk,
} from './src/framework/nodeChunkValidation'

const nodeDirectory = fileURLToPath(new URL('./src/nodes', import.meta.url))
const expectedNodeModules = readdirSync(nodeDirectory)
  .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
  .map((name) => `/src/nodes/${name}`)

function nodeChunkAssertionPlugin(): Plugin {
  return {
    name: 'exo-material-node-chunk-assertion',
    apply: 'build',
    generateBundle(_options, bundle) {
      const result = validateNodeChunkBundle(Object.values(bundle) as BundleChunk[], {
        entryModules: ['/src/editor.tsx', '/src/panel.tsx'],
        nodeModuleMarker: '/src/nodes/',
        expectedNodeModules,
      })
      if (!result.ok) this.error(result.error)
    },
  }
}

// GitHub Pages serves the plugin from a child path of the shell site.
// Development keeps the root base so the second-origin server is simple.
export default defineConfig(({ command }) => ({
  base: process.env.EXO_BASE_PATH ?? (command === 'build' ? '/exo-material/' : '/'),
  plugins: [react(), nodeChunkAssertionPlugin()],
  server: {
    port: 5175,
    strictPort: true,
    cors: true,
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      input: ['plugin.html', 'editor.html', 'panel.html'],
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/')
          if (normalized.includes('/src/nodes/')) return 'nodes'
          return undefined
        },
      },
    },
  },
}))
