import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { sqliteTable, text } from 'drizzle-orm/sqlite-core'
import { eq, desc } from 'drizzle-orm'
import { TripSchema, type Trip } from '@tms/shared'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

export const tripsTable = sqliteTable('trips', {
  id: text('id').primaryKey(),
  slug: text('slug').notNull(),
  title: text('title').notNull(),
  json: text('json').notNull(),
  updatedAt: text('updated_at').notNull()
})
export const cacheTable = sqliteTable('cache', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  createdAt: text('created_at').notNull()
})
export const settingsTable = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull()
})

/**
 * `nativeBinding` points at a better_sqlite3.node built for the runtime in use. Electron needs its own build
 * (a different Node ABI than the one in node_modules, which tests and the dev server use), so the desktop app
 * passes its copy instead of rebuilding the shared one.
 */
export function openDb(dataDir: string, o: { nativeBinding?: string } = {}) {
  mkdirSync(dataDir, { recursive: true })
  const sqlite = new Database(join(dataDir, 'studio.db'), o.nativeBinding ? { nativeBinding: o.nativeBinding } : {})
  sqlite.pragma('journal_mode = WAL')
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS trips (id TEXT PRIMARY KEY, slug TEXT NOT NULL, title TEXT NOT NULL, json TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `)
  return drizzle(sqlite)
}
export type Db = ReturnType<typeof openDb>

export function listTrips(db: Db) {
  return db.select().from(tripsTable).orderBy(desc(tripsTable.updatedAt)).all().map((r) => {
    const t = JSON.parse(r.json) as Trip
    return {
      id: r.id, slug: r.slug, title: r.title, updatedAt: r.updatedAt,
      heroPhotoId: t.heroPhotoId, dayCount: t.days.length,
      placeCount: t.days.reduce((n, d) => n + d.items.filter((i) => i.type === 'place').length, 0)
    }
  })
}

export function getTrip(db: Db, id: string): Trip | undefined {
  const r = db.select().from(tripsTable).where(eq(tripsTable.id, id)).get()
  return r ? TripSchema.parse(JSON.parse(r.json)) : undefined
}

export function saveTrip(db: Db, trip: Trip): Trip {
  const t = { ...trip, updatedAt: new Date().toISOString() }
  const row = { id: t.id, slug: t.slug, title: t.title, json: JSON.stringify(t), updatedAt: t.updatedAt }
  db.insert(tripsTable).values(row).onConflictDoUpdate({ target: tripsTable.id, set: row }).run()
  return t
}

export function deleteTrip(db: Db, id: string) {
  db.delete(tripsTable).where(eq(tripsTable.id, id)).run()
}

const DAY = 24 * 3600 * 1000
export function cacheGet(db: Db, key: string, ttlMs = 7 * DAY): unknown | undefined {
  const r = db.select().from(cacheTable).where(eq(cacheTable.key, key)).get()
  if (!r) return undefined
  if (Date.now() - new Date(r.createdAt).getTime() > ttlMs) return undefined
  return JSON.parse(r.value)
}
export function cacheSet(db: Db, key: string, value: unknown) {
  const row = { key, value: JSON.stringify(value), createdAt: new Date().toISOString() }
  db.insert(cacheTable).values(row).onConflictDoUpdate({ target: cacheTable.key, set: row }).run()
}

export function settingGet(db: Db, key: string): string | undefined {
  return db.select().from(settingsTable).where(eq(settingsTable.key, key)).get()?.value
}
export function settingSet(db: Db, key: string, value: string) {
  db.insert(settingsTable).values({ key, value }).onConflictDoUpdate({ target: settingsTable.key, set: { value } }).run()
}
