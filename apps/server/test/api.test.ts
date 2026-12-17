import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hc } from 'hono/client'
import { buildSampleTrip, decryptJson, TripSchema } from '@tms/shared'
import { createApp, openDb, type AppType } from '../src/index'
import { exportTrip } from '../src/exporter'
import { fossgisThrottle } from '../src/providers/throttle'

let dir: string
let app: ReturnType<typeof createApp>
const H = { 'x-tms-token': 't' }

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'tms-'))
  const viewer = join(dir, 'viewer')
  mkdirSync(join(viewer, 'assets'), { recursive: true })
  writeFileSync(join(viewer, 'index.html'), '<title>Trip</title>')
  writeFileSync(join(viewer, 'trip.json'), '{"sample":true}')
  app = createApp({
    db: openDb(join(dir, 'data')), dataDir: join(dir, 'data'), token: 't',
    secrets: { encrypt: (s) => s, decrypt: (s) => s }, viewerDist: viewer
  })
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const call = (path: string, init: RequestInit = {}) => app.request(path, { ...init, headers: { ...H, 'content-type': 'application/json', ...(init.headers ?? {}) } })

describe('server api', () => {
  it('requires the token', async () => {
    expect((await app.request('/api/trips')).status).toBe(401)
    expect((await call('/api/trips')).status).toBe(200)
  })

  it('creates, saves, lists, duplicates and deletes trips', async () => {
    const created = await (await call('/api/trips', { method: 'POST', body: JSON.stringify({ title: 'Test Trip' }) })).json() as any
    expect(created.slug).toBe('test-trip')
    const sample = { ...buildSampleTrip(), id: created.id }
    expect((await call(`/api/trips/${created.id}`, { method: 'PUT', body: JSON.stringify(sample) })).status).toBe(200)

    const list = await (await call('/api/trips')).json() as any[]
    expect(list[0].dayCount).toBe(3)

    const copy = await (await call(`/api/trips/${created.id}/duplicate`, { method: 'POST' })).json() as any
    expect(copy.id).not.toBe(created.id)
    const orig = TripSchema.parse(sample)
    const origPlaceId = (orig.days[0].items[0] as any).place.id
    expect(JSON.stringify(copy)).not.toContain(origPlaceId)

    expect((await call(`/api/trips/${copy.id}`, { method: 'DELETE' })).status).toBe(200)
    expect((await call(`/api/trips/${copy.id}`)).status).toBe(404)
  })

  it('rejects an invalid trip', async () => {
    const r = await call('/api/trips/x', { method: 'PUT', body: JSON.stringify({ id: 'x' }) })
    expect(r.status).toBe(400)
  })

  it('imports GPX and returns stats', async () => {
    const xml = '<gpx><trk><trkseg><trkpt lat="35.50" lon="138.80"><ele>900</ele></trkpt><trkpt lat="35.51" lon="138.80"><ele>1100</ele></trkpt></trkseg></trk></gpx>'
    const r = await (await call('/api/gpx', { method: 'POST', body: JSON.stringify({ xml }) })).json() as any
    expect(r.ascentM).toBe(200)
    expect(r.distanceM).toBeGreaterThan(1000)
  })

  it('falls back to a straight line when the routers are unreachable', async () => {
    const orig = globalThis.fetch
    globalThis.fetch = (async () => { throw new Error('offline') }) as typeof fetch
    fossgisThrottle.gapMs = 0
    try {
      const r = await (await call('/api/route', { method: 'POST', body: JSON.stringify({ mode: 'car', points: [[139, 35], [139.1, 35.1]] }) })).json() as any
      expect(r.source).toBe('straight')
      expect(r.warning).toMatch(/Could not route/)
    } finally { globalThis.fetch = orig; fossgisThrottle.gapMs = 1500 }
  })

  it('routes a flight as a great circle without any key', async () => {
    const r = await (await call('/api/route', { method: 'POST', body: JSON.stringify({ mode: 'flight', points: [[139.78, 35.55], [135.25, 34.43]] }) })).json() as any
    expect(r.coords.length).toBeGreaterThan(10)
  })

  it('never returns stored API keys', async () => {
    await call('/api/settings', { method: 'PUT', body: JSON.stringify({ geoapifyKey: 'abc123' }) })
    const s = await (await call('/api/settings')).json() as any
    expect(s.hasGeoapifyKey).toBe(true)
    expect(JSON.stringify(s)).not.toContain('abc123')
  })

  it('keeps the passphrase out of the preview', async () => {
    const list = await (await call('/api/trips')).json() as any[]
    const id = list[0].id
    const withPw = { ...buildSampleTrip(), id, password: 'hunter2' }
    await call(`/api/trips/${id}`, { method: 'PUT', body: JSON.stringify(withPw) })
    const plain = await (await call(`/preview/${id}/trip.json`)).text()
    expect(plain).not.toContain('100 Views') // protected trips are previewed encrypted, see the next test
    const body = await (await call(`/preview/${id}/trip.enc`)).text()
    expect(body).not.toContain('100 Views')
    expect(body).not.toContain('hunter2')
    expect(typeof hc<AppType>).toBe('function')
  })

  it('previews a protected trip the way visitors get it: encrypted, behind the passphrase page', async () => {
    const id = ((await (await call('/api/trips')).json()) as any[])[0].id
    await call(`/api/trips/${id}`, { method: 'PUT', body: JSON.stringify({ ...buildSampleTrip(), id, password: 'open sesame' }) })
    expect((await call(`/preview/${id}/trip.json`)).status).toBe(404)
    const blob = await (await call(`/preview/${id}/trip.enc`)).json()
    expect(JSON.stringify(blob)).not.toContain('100 Views')
    expect(JSON.parse(await decryptJson(blob, 'open sesame')).title).toBe(buildSampleTrip().title)
    expect(JSON.parse(await decryptJson(blob, 'open sesame')).password).toBeUndefined()
    // without a passphrase the preview is plain again
    await call(`/api/trips/${id}`, { method: 'PUT', body: JSON.stringify({ ...buildSampleTrip(), id }) })
    expect((await call(`/preview/${id}/trip.enc`)).status).toBe(404)
    expect((await call(`/preview/${id}/trip.json`)).status).toBe(200)
  })

  it('loads the preview page and its files from an iframe with no header and no cookie', async () => {
    const id = ((await (await call('/api/trips')).json()) as any[])[0].id
    const bare = (path: string) => app.request(path) // what a sub-resource request from an iframe looks like
    // the page address carries the token, so relative files (./assets/…, trip.json) keep it
    expect((await bare(`/preview/${id}/k-t/index.html`)).status).toBe(200)
    expect(await (await bare(`/preview/${id}/k-t/trip.json`)).text()).toContain('100 Views')
    expect((await bare(`/preview/${id}/k-t/`)).status).toBe(200)
    // wrong or missing token stays locked
    expect((await bare(`/preview/${id}/k-wrong/trip.json`)).status).toBe(401)
    expect((await bare(`/preview/${id}/trip.json`)).status).toBe(401)
    // the path token does not open the API
    expect((await bare(`/api/trips/k-t`)).status).toBe(401)
  })

  it('serves the built editor without a token but keeps data behind it', async () => {
    const editor = join(dir, 'editor')
    mkdirSync(join(editor, 'assets'), { recursive: true })
    writeFileSync(join(editor, 'index.html'), '<title>Editor</title>')
    writeFileSync(join(editor, 'assets', 'a.js'), 'console.log(1)')
    const a = createApp({ db: openDb(join(dir, 'data2')), dataDir: join(dir, 'data2'), token: 't', viewerDist: join(dir, 'viewer'), editorDist: editor })
    expect(await (await a.request('/')).text()).toContain('Editor')
    expect((await a.request('/assets/a.js')).status).toBe(200)
    expect((await a.request('/some/client/route')).status).toBe(200) // falls back to index.html
    expect((await a.request('/api/trips')).status).toBe(401)
    expect((await a.request('/photos/x.webp')).status).toBe(401)
    expect((await a.request('/health')).status).toBe(200)
  })
})

describe('export', () => {
  const base = () => ({ viewerDist: join(dir, 'viewer'), photosDir: join(dir, 'data', 'photos'), outDir: join(dir, 'out') })

  it('writes a plain trip.json and no sample data leak', async () => {
    const trip = { ...buildSampleTrip(), slug: 'plain' }
    const r = await exportTrip({ ...base(), trip, zip: true })
    expect(r.encrypted).toBe(false)
    expect(JSON.parse(readFileSync(join(r.folder, 'trip.json'), 'utf8')).title).toBe('100 Views of Mount Fuji')
    expect(existsSync(r.zipPath!)).toBe(true)
  })

  it('encrypts when a password is set and removes plain trip.json', async () => {
    const trip = { ...buildSampleTrip(), slug: 'locked', password: 'amber-maple-river-cedar' }
    const r = await exportTrip({ ...base(), trip, iterations: 1000 })
    expect(r.encrypted).toBe(true)
    expect(existsSync(join(r.folder, 'trip.json'))).toBe(false)
    const raw = readFileSync(join(r.folder, 'trip.enc'), 'utf8')
    expect(raw).not.toContain('Fuji')
    expect(raw).not.toContain('amber-maple')
    const json = await decryptJson(JSON.parse(raw), 'amber-maple-river-cedar')
    const out = JSON.parse(json)
    expect(out.title).toBe('100 Views of Mount Fuji')
    expect(out.password).toBeUndefined()
  })
})
