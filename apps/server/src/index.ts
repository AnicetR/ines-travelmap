import { serve } from '@hono/node-server'
import { createApp, type AppContext } from './app'
import { openDb } from './db'
import { chmodSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { plainSecretStore, type SecretStore } from './settings'
import { applySeed } from './seed'

export type { AppType } from './app'
export { createApp } from './app'
export { openDb } from './db'
export { exportTrip } from './exporter'
export { tools } from './tools'
export { applySeed, buildSeed, writeSeed } from './seed'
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
  /** Folder with seed.json (and photos/) applied once, the first time this data folder is used. */
  seedDir?: string
  /** Path to a better_sqlite3.node built for this runtime (Electron). Default: the one in node_modules. */
  sqliteBinding?: string
}

/** Starts the server on 127.0.0.1. port 0 → random free port. */
export function startServer(o: StartOptions): Promise<{ port: number; close: () => void }> {
  const db = openDb(o.dataDir, { nativeBinding: o.sqliteBinding })
  if (o.seedDir) {
    try {
      const r = applySeed(db, o.seedDir, join(o.dataDir, 'photos'))
      if (r.applied) console.log(`Seeded ${r.trips} trip(s) and ${r.settings} setting(s) from ${o.seedDir}`)
    } catch (e) { console.warn(`Seed ignored: ${(e as Error).message}`) }
  }
  const ctx: AppContext = {
    db,
    dataDir: o.dataDir, token: o.token, secrets: o.secrets ?? plainSecretStore,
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
