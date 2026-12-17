import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// GitHub Pages serves the plugin from a child path of the shell site.
// Development keeps the root base so the second-origin server is simple.
export default defineConfig(({ command }) => ({
  base: process.env.EXO_BASE_PATH ?? (command === 'build' ? '/exo-material/' : '/'),
  plugins: [react()],
  server: {
    port: 5175,
    strictPort: true,
    cors: true,
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      input: ['plugin.html', 'editor.html', 'panel.html'],
    },
  },
}))
