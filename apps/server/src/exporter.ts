import { zipSync } from 'fflate'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { encryptJson, hideStats, type Trip } from '@tms/shared'

export function usedPhotoIds(trip: Trip): string[] {
  const ids = new Set<string>()
  if (trip.heroPhotoId) ids.add(trip.heroPhotoId)
  for (const d of trip.days) {
    if (d.coverPhotoId) ids.add(d.coverPhotoId)
    for (const it of d.items) if (it.type === 'place') it.place.photoIds.forEach((p) => ids.add(p))
  }
  return [...ids]
}

export interface ExportOptions {
  trip: Trip
  viewerDist: string
  photosDir: string
  outDir: string
  zip?: boolean
  iterations?: number
}

export interface ExportResult {
  folder: string
  zipPath?: string
  encrypted: boolean
  photoCount: number
}

export async function exportTrip(o: ExportOptions): Promise<ExportResult> {
  if (!existsSync(join(o.viewerDist, 'index.html'))) {
    throw new Error('The client viewer has not been built yet. Run "pnpm build:viewer" first.')
  }
  const folder = join(o.outDir, o.trip.slug)
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  cpSync(o.viewerDist, folder, { recursive: true })
  // sample data in the viewer's public folder must never leak into an export
  rmSync(join(folder, 'trip.json'), { force: true })

  const photoDir = join(folder, 'photos')
  mkdirSync(photoDir, { recursive: true })
  let photoCount = 0
  for (const id of usedPhotoIds(o.trip)) {
    const src = join(o.photosDir, `${id}.webp`)
    if (existsSync(src)) { cpSync(src, join(photoDir, `${id}.webp`)); photoCount++ }
  }

  const { password, ...rest } = hideStats(o.trip)
  const json = JSON.stringify(rest)
  if (password) {
    writeFileSync(join(folder, 'trip.enc'), JSON.stringify(await encryptJson(json, password, o.iterations)))
  } else {
    writeFileSync(join(folder, 'trip.json'), json)
  }

  let zipPath: string | undefined
  if (o.zip) {
    const files: Record<string, Uint8Array> = {}
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name)
        if (statSync(p).isDirectory()) walk(p)
        else files[`${o.trip.slug}/${relative(folder, p).split('\\').join('/')}`] = readFileSync(p)
      }
    }
    walk(folder)
    zipPath = join(o.outDir, `${o.trip.slug}.zip`)
    writeFileSync(zipPath, zipSync(files))
  }
  return { folder, zipPath, encrypted: !!password, photoCount }
}
