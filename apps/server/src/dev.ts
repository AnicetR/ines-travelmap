// Standalone dev server so the editor can be developed in a normal browser.
import { resolve } from 'node:path'
import { startServer } from './index'

const root = resolve(import.meta.dirname, '../../..')
const { port } = await startServer({
  dataDir: resolve(root, '.data'),
  viewerDist: resolve(root, 'apps/viewer/dist'),
  seedDir: resolve(root, 'apps/server/seed'),
  token: 'dev',
  port: 8787
})
console.log(`Trip Map Studio server on http://127.0.0.1:${port} (token: dev)`)
