import { strFromU8, strToU8, unzipSync, zipSync, type Unzipped } from 'fflate'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { nanoid } from 'nanoid'
import { z } from 'zod'
import { TripSchema, type Trip } from '@tms/shared'
import { getTrip, saveTrip, type Db } from './db'
import { usedPhotoIds } from './exporter'

/**
 * A trip archive moves one trip, with its photos, from one computer's Trip Map Studio to another's.
 * It is not the website export: it holds the editable trip, so it keeps everything the editor knows
 * (including the export passphrase and the stats the website would hide). Treat the file as private.
 *
 *   manifest.json   { format, version, exportedAt, title }
 *   trip.json       the trip, as the editor stores it
 *   photos/<id>.webp
 */
export const ARCHIVE_FORMAT = 'trip-map-studio-trip'
const ManifestSchema = z.object({ format: z.literal(ARCHIVE_FORMAT), version: z.literal(1), exportedAt: z.string(), title: z.string() })

const PHOTO_NAME = /^photos\/([\w-]+)\.webp$/
const MAX_PHOTO_BYTES = 40 * 1024 * 1024
const MAX_TRIP_BYTES = 64 * 1024 * 1024
export const MAX_ARCHIVE_BYTES = 1024 * 1024 * 1024

export function buildArchive(trip: Trip, photosDir: string): { zip: Uint8Array; photoCount: number } {
  const files: Record<string, Uint8Array> = {}
  files['manifest.json'] = strToU8(JSON.stringify({ format: ARCHIVE_FORMAT, version: 1, exportedAt: new Date().toISOString(), title: trip.title }, null, 2))
  files['trip.json'] = strToU8(JSON.stringify(trip))
  let photoCount = 0
  for (const id of usedPhotoIds(trip)) {
    const file = join(photosDir, `${id}.webp`)
    if (!/^[\w-]+$/.test(id) || !existsSync(file)) continue
    files[`photos/${id}.webp`] = readFileSync(file)
    photoCount++
  }
  // webp is already compressed: store the photos, deflate only the text
  const zip = zipSync(Object.fromEntries(Object.entries(files).map(([name, data]) =>
    [name, [data, { level: name.endsWith('.webp') ? 0 : 6 }] as [Uint8Array, { level: 0 | 6 }]])))
  return { zip, photoCount }
}

const isWebp = (b: Uint8Array) => b.length > 12 && strFromU8(b.subarray(0, 4)) === 'RIFF' && strFromU8(b.subarray(8, 12)) === 'WEBP'

/** Same trip, new ids everywhere, so the copy is fully independent of the original. */
export function cloneWithNewIds(t: Trip): Trip {
  const copy: Trip = JSON.parse(JSON.stringify(t))
  const remap = new Map<string, string>()
  const nid = (old: string) => { if (!remap.has(old)) remap.set(old, nanoid(10)); return remap.get(old)! }
  copy.id = nanoid(10)
  for (const d of copy.days) {
    d.id = nid(d.id)
    for (const it of d.items) {
      if (it.type === 'place') it.place.id = nid(it.place.id)
      else { it.leg.id = nid(it.leg.id); it.leg.fromPlaceId = nid(it.leg.fromPlaceId); it.leg.toPlaceId = nid(it.leg.toPlaceId) }
    }
  }
  return copy
}

export interface ImportResult { id: string; title: string; photoCount: number; /** the trip already existed here, so this is a new copy */ copied: boolean }

export function importArchive(db: Db, photosDir: string, bytes: Uint8Array): ImportResult {
  if (bytes.length > MAX_ARCHIVE_BYTES) throw new Error('That file is too large to be a trip archive.')
  let entries: Unzipped
  try {
    // Only read what an archive may contain, and refuse to inflate anything unreasonably large (zip bombs).
    entries = unzipSync(bytes, {
      filter: (f) => (f.name === 'manifest.json' || f.name === 'trip.json' ? f.originalSize <= MAX_TRIP_BYTES : PHOTO_NAME.test(f.name) && f.originalSize <= MAX_PHOTO_BYTES)
    })
  } catch {
    throw new Error('That file is not a zip archive.')
  }
  const manifest = entries['manifest.json'] && ManifestSchema.safeParse(safeJson(entries['manifest.json']))
  if (!manifest?.success || !entries['trip.json']) {
    throw new Error('That zip is not a Trip Map Studio trip. Use a file made with "Save as zip" in the trip manager (the zip from Export is a website, not a trip).')
  }
  const parsed = TripSchema.safeParse(safeJson(entries['trip.json']))
  if (!parsed.success) throw new Error(`The trip inside this archive is invalid: ${parsed.error.issues[0]?.path.join('.') || 'trip'}: ${parsed.error.issues[0]?.message}`)

  let trip = parsed.data
  // Never overwrite a trip: if this one is already here, bring the archive in as a separate copy.
  const copied = !!getTrip(db, trip.id)
  if (copied) trip = { ...cloneWithNewIds(trip), title: `${trip.title} (imported)` }

  mkdirSync(photosDir, { recursive: true })
  let photoCount = 0
  for (const [name, data] of Object.entries(entries)) {
    const m = name.match(PHOTO_NAME)
    if (!m || !isWebp(data)) continue
    const to = join(photosDir, `${m[1]}.webp`)
    // photo ids are random, so a file that already exists under the same id is the same photo
    if (!existsSync(to)) writeFileSync(to, data)
    photoCount++
  }
  const saved = saveTrip(db, trip)
  return { id: saved.id, title: saved.title, photoCount, copied }
}

function safeJson(b: Uint8Array): unknown {
  try { return JSON.parse(strFromU8(b)) } catch { return undefined }
}

