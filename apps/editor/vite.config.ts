import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// The dev server listens on 127.0.0.1, the same host as the API, so the editor and the preview iframe it embeds
// are the same site (a cross-site iframe can render blank). Use http://127.0.0.1:5173, not localhost.
export default defineConfig({ base: './', plugins: [vue()], server: { host: '127.0.0.1', port: 5173, strictPort: true }, build: { target: 'es2020', chunkSizeWarningLimit: 1500 } })
