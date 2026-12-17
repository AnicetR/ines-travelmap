/**
 * Writes the seed the app is built with: the current settings (without API keys) and a trip.
 *
 *   pnpm seed:export                      latest edited trip from ./.data  → apps/server/seed/
 *   pnpm seed:export --trip <id|title>    a specific trip (repeatable)
 *   pnpm seed:export --data-dir <dir> --out <dir>
 */
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { openDb, listTrips } from '../src/db'
import { buildSeed, writeSeed } from '../src/seed'

const root = resolve(import.meta.dirname, '../../..')
const args = process.argv.slice(2)
const flag = (name: string) => args.flatMap((a, i) => (a === name ? [args[i + 1]] : [])).filter(Boolean)
const dataDir = resolve(flag('--data-dir')[0] ?? join(root, '.data'))
const outDir = resolve(flag('--out')[0] ?? join(import.meta.dirname, '../seed'))

if (!existsSync(join(dataDir, 'studio.db'))) throw new Error(`No data found in ${dataDir}. Run the app once, or pass --data-dir.`)
const db = openDb(dataDir)
const trips = listTrips(db)
const ids = flag('--trip').map((q) => {
  const t = trips.find((x) => x.id === q || x.title.toLowerCase() === q.toLowerCase())
  if (!t) throw new Error(`No trip "${q}". Trips: ${trips.map((x) => `${x.id} (${x.title})`).join(', ')}`)
  return t.id
})
const { seed, notes } = buildSeed(db, ids)
const { photos } = writeSeed(seed, outDir, join(dataDir, 'photos'))
for (const n of notes) console.log(`Note: ${n}`)
console.log(`Seed written to ${outDir}: ${seed.trips.map((t) => `"${t.title}"`).join(', ')}, ${Object.keys(seed.settings).length} settings, ${photos} photo(s).`)
console.log('API keys are never included. The seed folder is git-ignored; it is bundled when you run "pnpm --filter @tms/desktop dist".')
