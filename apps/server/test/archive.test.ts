import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { buildSampleTrip, type Trip } from '@tms/shared'
import { createApp, openDb } from '../src/index'
import { usedPhotoIds } from '../src/exporter'

const H = { 'x-tms-token': 't' }
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([4, 0, 0, 0]), Buffer.from('WEBPVP8 fake')])

let dir: string
const make = (name: string) => {
  const dataDir = join(dir, name)
  const app = createApp({ db: openDb(dataDir), dataDir, token: 't', secrets: { encrypt: (s) => s, decrypt: (s) => s }, viewerDist: dir })
  return { app, photos: join(dataDir, 'photos') }
}
const call = (app: ReturnType<typeof make>['app'], path: string, init: RequestInit = {}) => app.request(path, { ...init, headers: { ...H, ...(init.headers ?? {}) } })
const upload = (app: ReturnType<typeof make>['app'], bytes: Uint8Array) => {
  const fd = new FormData()
  fd.append('file', new File([bytes], 'trip.zip', { type: 'application/zip' }))
  return call(app, '/api/trips/import', { method: 'POST', body: fd })
}

beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'tms-archive-')) })
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('trip archive (move a trip between computers)', () => {
  let trip: Trip
  let zip: Uint8Array
  const A = () => make('a')
  let a: ReturnType<typeof make>

  beforeAll(async () => {
    a = A()
    trip = { ...buildSampleTrip(), id: 'trip-a', password: 'secret', heroPhotoId: 'hero1' }
    const firstPlace = trip.days.flatMap((d) => d.items).find((i) => i.type === 'place')!
    if (firstPlace.type === 'place') firstPlace.place.photoIds = ['pa1', 'pa2']
    const photoIds = usedPhotoIds(trip)
    expect(photoIds.length).toBeGreaterThan(0)
    for (const id of photoIds) writeFileSync(join(a.photos, `${id}.webp`), WEBP)
    expect((await call(a.app, '/api/trips', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ title: 'x' }) })).status).toBe(200)
    expect((await call(a.app, '/api/trips/trip-a', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(trip) })).status).toBe(200)
    const r = await call(a.app, '/api/trips/trip-a/archive')
    expect(r.headers.get('content-type')).toBe('application/zip')
    expect(r.headers.get('content-disposition')).toContain('.tripmap.zip')
    zip = new Uint8Array(await r.arrayBuffer())
  })

  it('holds the manifest, the trip and only the photos it uses', () => {
    const files = unzipSync(zip)
    expect(Object.keys(files).sort()).toEqual(['manifest.json', 'trip.json', ...usedPhotoIds(trip).map((id) => `photos/${id}.webp`)].sort())
    expect(JSON.parse(Buffer.from(files['trip.json']).toString()).password).toBe('secret')
  })

  it('imports on a fresh install with the same ids and the photos', async () => {
    const b = make('b')
    const r = await upload(b.app, zip)
    const body = await r.json() as any
    expect(r.status).toBe(200)
    expect(body).toMatchObject({ ok: true, id: 'trip-a', copied: false, photoCount: usedPhotoIds(trip).length })
    for (const id of usedPhotoIds(trip)) expect(readFileSync(join(b.photos, `${id}.webp`)).equals(WEBP)).toBe(true)
    const got = await (await call(b.app, '/api/trips/trip-a')).json() as Trip
    expect(got.days).toEqual(trip.days)
  })

  it('never overwrites: importing a trip that exists makes a separate copy', async () => {
    const r = await (await upload(a.app, zip)).json() as any
    expect(r).toMatchObject({ ok: true, copied: true })
    expect(r.id).not.toBe('trip-a')
    expect(r.title).toBe(`${trip.title} (imported)`)
    const list = await (await call(a.app, '/api/trips')).json() as any[]
    expect(list.map((t) => t.id)).toContain('trip-a')
    expect(list.map((t) => t.id)).toContain(r.id)
  })

  it('refuses files that are not a trip archive', async () => {
    const b = make('c')
    const notZip = await upload(b.app, strToU8('hello'))
    expect(notZip.status).toBe(400)
    expect((await notZip.json() as any).error).toMatch(/not a zip/)
    // the website export is a zip too, but has no manifest
    const site = await upload(b.app, zipSync({ 'my-trip/index.html': strToU8('<html>'), 'my-trip/trip.json': strToU8('{}') }))
    expect(site.status).toBe(400)
    expect((await site.json() as any).error).toMatch(/website/)
    const badTrip = await upload(b.app, zipSync({
      'manifest.json': strToU8(JSON.stringify({ format: 'trip-map-studio-trip', version: 1, exportedAt: 'now', title: 'x' })),
      'trip.json': strToU8('{"id":"z"}')
    }))
    expect(badTrip.status).toBe(400)
    expect((await badTrip.json() as any).error).toMatch(/invalid/)
    expect(((await (await call(b.app, '/api/trips')).json()) as any[]).length).toBe(0)
  })

  it('ignores entries that are not photos (path traversal, other files, fake images)', async () => {
    const b = make('d')
    const files = unzipSync(zip)
    const evil = zipSync({
      ...files,
      '../../evil.webp': WEBP,
      'photos/../escape.webp': WEBP,
      'photos/notimage.webp': strToU8('not a webp at all'),
      'photos/script.js': strToU8('alert(1)')
    })
    expect((await upload(b.app, evil)).status).toBe(200)
    expect(existsSync(join(dir, 'evil.webp'))).toBe(false)
    expect(existsSync(join(dir, 'd', 'escape.webp'))).toBe(false)
    expect(existsSync(join(b.photos, 'notimage.webp'))).toBe(false)
    expect(existsSync(join(b.photos, 'script.js'))).toBe(false)
  })

  it('404s for an unknown trip and needs the token', async () => {
    expect((await call(a.app, '/api/trips/nope/archive')).status).toBe(404)
    expect((await a.app.request('/api/trips/trip-a/archive')).status).toBe(401)
  })
})
