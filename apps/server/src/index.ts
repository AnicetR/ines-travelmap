import { serve } from '@hono/node-server'
import { createApp, type AppContext } from './app'
import { openDb } from './db'
import { chmodSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { plainSecretStore, type SecretStore } from './settings'

export type { AppType } from './app'
export { createApp } from './app'
export { openDb } from './db'
export { exportTrip } from './exporter'
export { tools } from './tools'
export { routeOnRails, buildRailQuery } from './providers/train'
export { buildNearbyQuery, parseNearby } from './providers/nearby'

export interface StartOptions {
  dataDir: string
  viewerDist: string
  editorDist?: string
  token: string
  port?: number
  secrets?: SecretStore
  corsOrigins?: string[]
}

/** Starts the server on 127.0.0.1. port 0 → random free port. */
export function startServer(o: StartOptions): Promise<{ port: number; close: () => void }> {
  const ctx: AppContext = {
    db: openDb(o.dataDir), dataDir: o.dataDir, token: o.token, secrets: o.secrets ?? plainSecretStore,
    viewerDist: o.viewerDist, editorDist: o.editorDist, corsOrigins: o.corsOrigins
  }
  const app = createApp(ctx)
  return new Promise((resolve) => {
    const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: o.port ?? 0 }, (info) => {
      // Lets the stdio MCP server find this running app. Readable by the current user only.
      const file = join(o.dataDir, 'connection.json')
      writeFileSync(file, JSON.stringify({ port: info.port, token: o.token, pid: process.pid, startedAt: new Date().toISOString() }), { mode: 0o600 })
      chmodSync(file, 0o600)
      resolve({ port: info.port, close: () => { rmSync(file, { force: true }); server.close() } })
    })
  })
}
