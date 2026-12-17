import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createApp, openDb, startServer } from '../src/index'
import { fossgisThrottle } from '../src/providers/throttle'

let dir: string
let app: ReturnType<typeof createApp>
const realFetch = globalThis.fetch
const J = (o: unknown) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } })

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'tms-tools-'))
  const viewer = join(dir, 'viewer')
  mkdirSync(viewer, { recursive: true })
  writeFileSync(join(viewer, 'index.html'), '<title>Trip</title>')
  app = createApp({ db: openDb(join(dir, 'data')), dataDir: join(dir, 'data'), token: 't', secrets: { encrypt: (s) => s, decrypt: (s) => s }, viewerDist: viewer })
  fossgisThrottle.gapMs = 0
})
afterEach(() => { globalThis.fetch = realFetch })
afterAll(() => { fossgisThrottle.gapMs = 1500; rmSync(dir, { recursive: true, force: true }) })

async function call(name: string, args: unknown = {}) {
  const r = await app.request(`/api/tools/${name}`, { method: 'POST', headers: { 'x-tms-token': 't', 'content-type': 'application/json' }, body: JSON.stringify(args) })
  const body = (await r.json()) as any
  return { status: r.status, ...body }
}
const idOf = (text: string, kind: 'Added place' | 'Added day' | 'Added leg') => new RegExp(`${kind} ([\\w-]+)`).exec(text)![1]

describe('MCP tools', () => {
  it('requires the token and lists tools with JSON schemas, none about KML', async () => {
    expect((await app.request('/api/tools')).status).toBe(401)
    const list = (await (await app.request('/api/tools', { headers: { 'x-tms-token': 't' } })).json()) as any[]
    const names = list.map((t) => t.name)
    expect(names).toEqual(expect.arrayContaining(['list_trips', 'get_trip', 'create_trip', 'add_day', 'add_place', 'add_leg', 'update_leg', 'reroute_leg', 'search_places', 'export_trip']))
    expect(names.some((n) => /kml|kmz|import/i.test(n))).toBe(false)
    expect(list.find((t) => t.name === 'add_place').inputSchema.properties.tripId).toBeDefined()
  })

  it('reports bad arguments and unknown tools clearly', async () => {
    expect((await call('nope')).status).toBe(404)
    const bad = await call('add_day', { tripId: 'x' })
    expect(bad.status).toBe(400)
    expect(bad.error).toMatch(/title/)
    expect((await call('get_trip', { tripId: 'missing' })).error).toMatch(/No trip/)
  })

  it('builds a trip: days, places (shared across days), custom-path legs, mode changes', async () => {
    const created = await call('create_trip', { title: 'Tool Trip' })
    const tripId = /Trip (\S+) "Tool Trip"/.exec(created.result)![1]

    const d1 = idOf((await call('add_day', { tripId, title: 'DAY ONE', date: '2027-04-05' })).result, 'Added day')
    const d2 = idOf((await call('add_day', { tripId, title: 'DAY TWO' })).result, 'Added day')

    const a = idOf((await call('add_place', { tripId, dayId: d1, name: 'Start', nameLocal: '出発', kind: 'station', lng: 139.1, lat: 35.2 })).result, 'Added place')
    const b = idOf((await call('add_place', { tripId, dayId: d1, name: 'Ryokan', kind: 'lodging', lng: 139.2, lat: 35.3 })).result, 'Added place')

    // hike with elevation from a mocked Open-Meteo
    globalThis.fetch = (async (u: string) => J({ elevation: String(u).split('latitude=')[1].split('&')[0].split(',').map((_, i) => 100 + i * 50) })) as typeof fetch
    const coords = Array.from({ length: 6 }, (_, i) => [139.1 + i * 0.02, 35.2 + i * 0.02])
    const leg = await call('add_leg', { tripId, dayId: d1, fromPlaceId: a, toPlaceId: b, mode: 'hike', geometry: 'custom', coords, label: 'Fuji long trail' })
    expect(leg.result).toMatch(/hike .* path imported/)
    const legId = idOf(leg.result, 'Added leg')

    let out = (await call('get_trip', { tripId })).result as string
    expect(out).toContain('(imported)'.slice(0, 0) + 'path=imported')
    expect(out).toMatch(/↑\d+m ↓\d+m/)

    // changing a hike to a car keeps the supplied geometry and drops hiking stats
    const upd = await call('update_leg', { tripId, legId, mode: 'car' })
    expect(upd.result).toMatch(/geometry kept/)
    out = (await call('get_trip', { tripId })).result
    expect(out).toContain('car "Fuji long trail"')
    expect(out).not.toMatch(/↑\d+m/)

    // a place shared by two days is one place, edited everywhere
    await call('add_place', { tripId, dayId: d2, existingPlaceId: b })
    await call('update_place', { tripId, placeId: b, nameLocal: '旅館', name: 'Mikawaya Ryokan' })
    const full = (await call('get_trip', { tripId, detail: 'full' })).result
    const copies = full.days.flatMap((d: any) => d.items.filter((i: any) => i.type === 'place' && i.place.id === b))
    expect(copies).toHaveLength(2)
    expect(copies.every((c: any) => c.place.name === 'Mikawaya Ryokan' && c.place.nameLocal === '旅館')).toBe(true)

    // removing a place removes the legs that touch it
    await call('remove_item', { tripId, dayId: d1, itemId: a })
    out = (await call('get_trip', { tripId })).result
    expect(out).not.toContain('leg [')
  })

  it('keeps independent markers beside a leg: shown in the day, never an end of a leg', async () => {
    const tripId = /Trip (\S+) /.exec((await call('create_trip', { title: 'Marker Trip' })).result)![1]
    const d = idOf((await call('add_day', { tripId, title: 'Hike' })).result, 'Added day')
    const a = idOf((await call('add_place', { tripId, dayId: d, name: 'A', lng: 139.1, lat: 35.2 })).result, 'Added place')
    const b = idOf((await call('add_place', { tripId, dayId: d, name: 'B', lng: 139.3, lat: 35.4 })).result, 'Added place')
    const a1 = idOf((await call('add_place', { tripId, dayId: d, name: 'A1', kind: 'viewpoint', lng: 139.15, lat: 35.25, independent: true, description: 'Great view', position: 1 })).result, 'Added place')

    // the marker is stored flagged, in the position asked for
    const full = (await call('get_trip', { tripId, detail: 'full' })).result
    expect(full.days[0].items.map((i: any) => i.place.name)).toEqual(['A', 'A1', 'B'])
    expect(full.days[0].items[1].place.independent).toBe(true)
    expect(full.days[0].items[0].place.independent).toBeUndefined()
    expect((await call('get_trip', { tripId })).result).toContain('◦ marker [' + a1 + ']')

    // one leg from A to B; markers cannot be its ends
    const coords = [[139.1, 35.2], [139.15, 35.25], [139.3, 35.4]]
    expect((await call('add_leg', { tripId, dayId: d, fromPlaceId: a, toPlaceId: a1, mode: 'hike', geometry: 'straight' })).error).toMatch(/Independent markers/)
    expect((await call('add_leg', { tripId, dayId: d, fromPlaceId: a, toPlaceId: b, mode: 'hike', geometry: 'custom', coords })).result).toMatch(/Added leg/)
    const legs = (await call('get_trip', { tripId, detail: 'full' })).result.days[0].items.filter((i: any) => i.type === 'leg')
    expect(legs).toHaveLength(1)

    // a place that a leg touches cannot become a marker; the marker can turn back into a stop
    expect((await call('update_place', { tripId, placeId: a, independent: true })).error).toMatch(/cannot be an independent marker/)
    await call('update_place', { tripId, placeId: a1, independent: false })
    expect((await call('get_trip', { tripId, detail: 'full' })).result.days[0].items.find((i: any) => i.place?.id === a1).place.independent).toBeUndefined()
  })

  it('rejects a custom leg with no coordinates, and routes with the free routers otherwise', async () => {
    const tripId = /Trip (\S+) /.exec((await call('create_trip', { title: 'Route Trip' })).result)![1]
    const d = idOf((await call('add_day', { tripId, title: 'D' })).result, 'Added day')
    const a = idOf((await call('add_place', { tripId, dayId: d, name: 'A', lng: 139.1, lat: 35.2 })).result, 'Added place')
    const b = idOf((await call('add_place', { tripId, dayId: d, name: 'B', lng: 139.2, lat: 35.3 })).result, 'Added place')
    expect((await call('add_leg', { tripId, dayId: d, fromPlaceId: a, toPlaceId: b, mode: 'car', geometry: 'custom' })).error).toMatch(/coords/)

    globalThis.fetch = (async () => J({ code: 'Ok', routes: [{ distance: 5000, duration: 600, geometry: { coordinates: [[139.1, 35.2], [139.15, 35.25], [139.2, 35.3]] } }] })) as typeof fetch
    const r = await call('add_leg', { tripId, dayId: d, fromPlaceId: a, toPlaceId: b, mode: 'car' })
    expect(r.result).toMatch(/path routed\/osrm/)
  })

  it('delete_trip needs the exact title', async () => {
    const tripId = /Trip (\S+) /.exec((await call('create_trip', { title: 'Doomed' })).result)![1]
    expect((await call('delete_trip', { tripId, confirmTitle: 'nope' })).error).toMatch(/does not match/)
    expect((await call('delete_trip', { tripId, confirmTitle: 'Doomed' })).result).toMatch(/Deleted/)
  })
})

describe('place search tools', () => {
  it('lists nearby_places and search_places with the place types in their descriptions', async () => {
    const list = (await (await app.request('/api/tools', { headers: { 'x-tms-token': 't' } })).json()) as any[]
    const nearbyTool = list.find((t) => t.name === 'nearby_places')
    expect(nearbyTool.description).toMatch(/bus.*ferry/)
    expect(list.find((t) => t.name === 'search_places').inputSchema.properties.types).toBeDefined()
  })

  it('finds places of a type around a point, and refuses unknown types', async () => {
    globalThis.fetch = (async () => J({ elements: [
      { type: 'node', id: 5, lat: 35.5, lon: 138.77, tags: { amenity: 'ferry_terminal', name: 'Kojiri Pier', 'name:ja': '小尻桟橋' } }
    ] })) as typeof fetch
    const ok = await call('nearby_places', { lng: 138.77, lat: 35.5, types: ['ferry'] })
    expect(ok.result[0]).toMatchObject({ name: 'Kojiri Pier', nameLocal: '小尻桟橋', kind: 'port', category: 'ferry' })
    expect((await call('nearby_places', { lng: 138.77, lat: 35.5, types: ['spaceport'] })).status).toBe(400)
    expect((await call('search_places', { query: 'Motosu', types: ['bus'] })).error).toMatch(/lng and lat/)
    const found = await call('search_places', { query: 'Kojiri', types: ['ferry'], lng: 138.77, lat: 35.5 })
    expect(found.result[0].kind).toBe('port')
  })
})

describe('concurrent edits', () => {
  it('refuses a save made from an outdated copy of a trip changed through the tools', async () => {
    const tripId = /Trip (\S+) /.exec((await call('create_trip', { title: 'Shared' })).result)![1]
    const h = { 'x-tms-token': 't', 'content-type': 'application/json' }
    const copy = (await (await app.request(`/api/trips/${tripId}`, { headers: h })).json()) as any
    await new Promise((r) => setTimeout(r, 5))
    await call('update_trip', { tripId, title: 'Changed by MCP' })
    const stale = await app.request(`/api/trips/${tripId}`, { method: 'PUT', headers: { ...h, 'x-base-updated-at': copy.updatedAt }, body: JSON.stringify({ ...copy, title: 'Editor overwrite' }) })
    expect(stale.status).toBe(409)
    expect(((await call('get_trip', { tripId })).result as string)).toContain('Changed by MCP')
    const now = (await (await app.request(`/api/trips/${tripId}`, { headers: h })).json()) as any
    const ok = await app.request(`/api/trips/${tripId}`, { method: 'PUT', headers: { ...h, 'x-base-updated-at': now.updatedAt }, body: JSON.stringify({ ...now, title: 'Editor edit' }) })
    expect(ok.status).toBe(200)
  })
})

describe('connection file', () => {
  it('is written for the MCP process and removed on close', async () => {
    const d = mkdtempSync(join(tmpdir(), 'tms-conn-'))
    const srv = await startServer({ dataDir: join(d, 'data'), viewerDist: d, token: 'secret-token', port: 0 })
    const file = join(d, 'data', 'connection.json')
    const j = JSON.parse(readFileSync(file, 'utf8'))
    expect(j).toMatchObject({ port: srv.port, token: 'secret-token' })
    srv.close()
    expect(existsSync(file)).toBe(false)
    rmSync(d, { recursive: true, force: true })
  })
})
