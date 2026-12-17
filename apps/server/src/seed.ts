import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { TripSchema, type Trip } from '@tms/shared'
import { getTrip, listTrips, saveTrip, settingGet, settingSet, type Db } from './db'
import { PORTABLE_SETTING_KEYS, PRIVATE_SETTING_MASK, SettingsSchema, plainSecretStore, loadSettings } from './settings'
import { usedPhotoIds } from './exporter'

/**
 * A seed is the starting content of a fresh install: some trips and the router/server settings.
 * It never holds API keys or a trip's export passphrase. It is applied once per data folder.
 */
export const SeedSchema = z.object({
  version: z.literal(1),
  exportedAt: z.string(),
  settings: z.record(z.string()),
  trips: z.array(TripSchema)
})
export type Seed = z.infer<typeof SeedSchema>

const MARKER = 'seed.applied'
const SEED_FILE = 'seed.json'
const PHOTO = /^[\w-]+\.webp$/

/** Current settings (without keys) and the chosen trips (default: the most recently edited one). */
export function buildSeed(db: Db, tripIds?: string[]): { seed: Seed; notes: string[] } {
  const notes: string[] = []
  const all = listTrips(db)
  const ids = tripIds?.length ? tripIds : all.slice(0, 1).map((t) => t.id)
  const trips: Trip[] = ids.map((id) => {
    const t = getTrip(db, id)
    if (!t) throw new Error(`No trip with id "${id}". Trips: ${all.map((x) => `${x.id} (${x.title})`).join(', ') || 'none'}`)
    if (t.password) notes.push(`"${t.title}" has an export passphrase; it was left out of the seed.`)
    const { password: _p, ...rest } = t
    return rest as Trip
  })
  if (!trips.length) throw new Error('There is no trip to put in the seed.')
  const s = loadSettings(db, plainSecretStore)
  const settings = Object.fromEntries(PORTABLE_SETTING_KEYS.map((k) => [k, String(s[k])]))
  return { seed: { version: 1, exportedAt: new Date().toISOString(), settings, trips }, notes }
}

/** Writes seed.json and the photos the trips use into `outDir`. */
export function writeSeed(seed: Seed, outDir: string, photosDir: string): { photos: number } {
  mkdirSync(join(outDir, 'photos'), { recursive: true })
  writeFileSync(join(outDir, SEED_FILE), JSON.stringify(seed, null, 2) + '\n')
  let photos = 0
  for (const t of seed.trips) for (const id of usedPhotoIds(t)) {
    const file = `${id}.webp`
    if (PHOTO.test(file) && existsSync(join(photosDir, file))) { copyFileSync(join(photosDir, file), join(outDir, 'photos', file)); photos++ }
  }
  return { photos }
}

export interface SeedResult { applied: boolean; trips: number; settings: number; reason?: string }

/**
 * First run only. Adds the seed's trips (never overwriting one that exists) and fills settings that
 * were not set yet, then remembers that it ran, so deleting the trip later does not bring it back.
 */
export function applySeed(db: Db, seedDir: string, photosDir: string): SeedResult {
  const file = join(seedDir, SEED_FILE)
  if (!existsSync(file)) return { applied: false, trips: 0, settings: 0, reason: 'no seed file' }
  if (settingGet(db, MARKER) !== undefined) return { applied: false, trips: 0, settings: 0, reason: 'already applied' }

  const seed = SeedSchema.parse(JSON.parse(readFileSync(file, 'utf8')))
  const portable = SettingsSchema.omit(PRIVATE_SETTING_MASK).partial().strict()
  const settings = portable.parse(seed.settings) as Record<string, unknown>

  let nSettings = 0
  for (const [k, v] of Object.entries(settings)) {
    if (v === undefined || settingGet(db, k) !== undefined) continue
    settingSet(db, k, String(v))
    nSettings++
  }
  let nTrips = 0
  mkdirSync(photosDir, { recursive: true })
  for (const t of seed.trips) {
    if (getTrip(db, t.id)) continue
    saveTrip(db, t)
    nTrips++
    for (const id of usedPhotoIds(t)) {
      const file = `${id}.webp`
      const from = join(seedDir, 'photos', file), to = join(photosDir, file)
      if (PHOTO.test(file) && existsSync(from) && !existsSync(to)) copyFileSync(from, to)
    }
  }
  settingSet(db, MARKER, seed.exportedAt)
  return { applied: true, trips: nTrips, settings: nSettings }
}
