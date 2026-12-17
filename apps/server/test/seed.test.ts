import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildSampleTrip } from '@tms/shared'
import { getTrip, listTrips, openDb, saveTrip, settingGet, settingSet } from '../src/db'
import { applySeed, buildSeed, writeSeed } from '../src/seed'
import { loadSettings, plainSecretStore, saveSettings } from '../src/settings'
import { startServer } from '../src/index'

let dir: string
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'tms-seed-')) })
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** A source install: custom settings, an API key, a trip with an export passphrase and a photo. */
function source(name: string) {
  const data = join(dir, name)
  mkdirSync(join(data, 'photos'), { recursive: true })
  const db = openDb(data)
  saveSettings(db, plainSecretStore, { overpassUrl: 'https://maps.example.org/overpass/api/', routerForCar: 'valhalla', geoapifyKey: 'SECRET-KEY-123' })
  const trip = { ...buildSampleTrip(), id: 'tripSeed1', password: 'hunter2-hunter2', heroPhotoId: 'photoAAA' }
  saveTrip(db, trip)
  for (const t0 = Date.now(); Date.now() - t0 < 5;) { /* a later timestamp */ }
  saveTrip(db, { ...buildSampleTrip(), id: 'latest', title: 'Latest trip' })
  writeFileSync(join(data, 'photos', 'photoAAA.webp'), 'webp-bytes')
  return { data, db }
}

describe('seed', () => {
  it('exports current settings and the chosen trip without keys or passphrases', () => {
    const { data, db } = source('src1')
    const { seed, notes } = buildSeed(db, ['tripSeed1'])
    expect(seed.settings).toMatchObject({ overpassUrl: 'https://maps.example.org/overpass/api/', routerForCar: 'valhalla', routerForHike: 'valhalla' })
    expect(Object.keys(seed.settings)).not.toContain('geoapifyKey')
    expect(Object.keys(seed.settings)).not.toContain('orsKey')
    expect(seed.trips).toHaveLength(1)
    expect(seed.trips[0].password).toBeUndefined()
    expect(notes.join()).toMatch(/passphrase/)

    const out = join(dir, 'seed1')
    expect(writeSeed(seed, out, join(data, 'photos')).photos).toBe(1)
    const text = readFileSync(join(out, 'seed.json'), 'utf8')
    expect(text).not.toContain('SECRET-KEY-123')
    expect(text).not.toContain('hunter2')
    expect(existsSync(join(out, 'photos', 'photoAAA.webp'))).toBe(true)
  })

  it('defaults to the most recently edited trip', () => {
    const { db } = source('src2')
    expect(buildSeed(db).seed.trips.map((t) => t.id)).toEqual(['latest'])
    expect(() => buildSeed(db, ['nope'])).toThrow(/No trip with id/)
  })

  it('fills a fresh install once: trips, settings and photos, and not again after the trip is deleted', () => {
    const { data, db } = source('src3')
    const out = join(dir, 'seed3')
    writeSeed(buildSeed(db, ['tripSeed1']).seed, out, join(data, 'photos'))

    const fresh = join(dir, 'fresh3')
    const fdb = openDb(fresh)
    const r = applySeed(fdb, out, join(fresh, 'photos'))
    expect(r).toMatchObject({ applied: true, trips: 1, settings: 7 })
    expect(listTrips(fdb).map((t) => t.id)).toEqual(['tripSeed1'])
    expect(loadSettings(fdb, plainSecretStore)).toMatchObject({ overpassUrl: 'https://maps.example.org/overpass/api/', routerForCar: 'valhalla', geoapifyKey: '' })
    expect(readFileSync(join(fresh, 'photos', 'photoAAA.webp'), 'utf8')).toBe('webp-bytes')

    fdb.$client.prepare('delete from trips').run()
    expect(applySeed(fdb, out, join(fresh, 'photos'))).toMatchObject({ applied: false, reason: 'already applied' })
    expect(listTrips(fdb)).toHaveLength(0)
  })

  it('never overwrites what an existing install already has', () => {
    const { data, db } = source('src4')
    const out = join(dir, 'seed4')
    writeSeed(buildSeed(db, ['tripSeed1']).seed, out, join(data, 'photos'))

    const existing = join(dir, 'existing4')
    const edb = openDb(existing)
    saveTrip(edb, { ...buildSampleTrip(), id: 'tripSeed1', title: 'My own edits' })
    settingSet(edb, 'overpassUrl', 'https://mine.example.org/api/interpreter')
    applySeed(edb, out, join(existing, 'photos'))
    expect(getTrip(edb, 'tripSeed1')!.title).toBe('My own edits')
    expect(settingGet(edb, 'overpassUrl')).toBe('https://mine.example.org/api/interpreter')
    expect(settingGet(edb, 'routerForCar')).toBe('valhalla') // was not set, so the seed's value is used
  })

  it('does nothing without a seed, and rejects a seed that carries an API key', () => {
    const fresh = openDb(join(dir, 'fresh5'))
    expect(applySeed(fresh, join(dir, 'missing'), join(dir, 'fresh5', 'photos'))).toMatchObject({ applied: false, reason: 'no seed file' })
    const bad = join(dir, 'seed5')
    mkdirSync(bad)
    writeFileSync(join(bad, 'seed.json'), JSON.stringify({ version: 1, exportedAt: 'x', settings: { geoapifyKey: 'LEAK' }, trips: [] }))
    expect(() => applySeed(fresh, bad, join(dir, 'fresh5', 'photos'))).toThrow()
    expect(settingGet(fresh, 'geoapifyKey')).toBeUndefined()
  })

  it('seeds a new data folder when the server starts', async () => {
    const { data, db } = source('src6')
    const out = join(dir, 'seed6')
    writeSeed(buildSeed(db, ['tripSeed1']).seed, out, join(data, 'photos'))
    const viewer = join(dir, 'viewer6'); mkdirSync(viewer)
    const srv = await startServer({ dataDir: join(dir, 'fresh6'), viewerDist: viewer, token: 'tok', port: 0, seedDir: out })
    const get = async (p: string) => (await fetch(`http://127.0.0.1:${srv.port}${p}`, { headers: { 'x-tms-token': 'tok' } })).json() as Promise<any>
    expect((await get('/api/trips')).map((t: any) => t.title)).toEqual([buildSampleTrip().title])
    expect((await get('/api/settings')).routerForCar).toBe('valhalla')
    srv.close()
  })
})
