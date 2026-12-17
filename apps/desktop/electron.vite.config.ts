import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import { resolve } from 'node:path'

// Workspace packages are TypeScript sources, so bundle them. Native modules (better-sqlite3, sharp) stay external.
export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['@tms/server', '@tms/shared'] })],
    build: { rollupOptions: { external: ['sharp', 'better-sqlite3'], input: { index: resolve(__dirname, 'src/main/index.ts') } } }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    build: { rollupOptions: { input: { index: resolve(__dirname, 'src/preload/index.ts') }, output: { format: 'cjs', entryFileNames: '[name].cjs' } } }
  }
})
