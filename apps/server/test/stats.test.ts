import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildSampleTrip, hideStats, TripSchema, type Leg, type Trip } from '@tms/shared'
import { exportTrip } from '../src/exporter'
import { createApp, openDb } from '../src/index'

const legs = (t: Trip) => t.days.flatMap((d) => d.items.flatMap((i) => (i.type === 'leg' ? [i.leg] : [])))
const withStats = (t: Trip, showStats: Trip['showStats']): Trip => ({ ...t, showStats })
const off = { distance: false, duration: false, elevation: false }

let dir: string
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'tms-stats-'))
  mkdirSync(join(dir, 'viewer'), { recursive: true })
  writeFileSync(join(dir, 'viewer', 'index.html'), '<title>Trip</title>')
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('leg figures on the customer site', () => {
  it('are off for a trip that never chose', () => {
    const { showStats: _s, ...bare } = buildSampleTrip()
    expect(TripSchema.parse(bare).showStats).toEqual(off)
  })

  it('the sample has figures to hide (so these tests mean something)', () => {
    const l = legs(buildSampleTrip())
    expect(l.some((x) => x.distanceM > 0)).toBe(true)
    expect(l.some((x) => x.durationS)).toBe(true)
    expect(l.some((x) => x.ascentM !== undefined)).toBe(true)
    expect(l.some((x) => x.path.coords.some((c) => c.length > 2))).toBe(true)
  })

  it('removes what is not chosen and keeps what is', () => {
    const base = buildSampleTrip()
    const none = legs(hideStats(withStats(base, off)))
    for (const l of none) {
      expect(l.distanceM).toBe(0)
      expect(l.distanceLabel).toBeUndefined()
      expect(l.durationS).toBeUndefined()
      expect(l.ascentM).toBeUndefined()
      expect(l.descentM).toBeUndefined()
      expect(l.path.coords.every((c) => c.length === 2)).toBe(true)
    }
    const onlyDistance = legs(hideStats(withStats(base, { ...off, distance: true })))
    expect(onlyDistance.some((l) => l.distanceM > 0)).toBe(true)
    expect(onlyDistance.every((l) => l.durationS === undefined && l.ascentM === undefined)).toBe(true)
    const onlyElevation = legs(hideStats(withStats(base, { ...off, elevation: true })))
    expect(onlyElevation.some((l) => l.ascentM !== undefined)).toBe(true)
    expect(onlyElevation.some((l) => l.path.coords.some((c) => c.length > 2))).toBe(true)
    expect(onlyElevation.every((l) => l.distanceM === 0 && l.durationS === undefined)).toBe(true)
    // geometry itself is never touched
    const orig = legs(base).map((l) => l.path.coords.map((c) => [c[0], c[1]]))
    expect(legs(hideStats(withStats(base, off))).map((l) => l.path.coords)).toEqual(orig)
  })

  it('does not modify the trip it is given', () => {
    const base = withStats(buildSampleTrip(), off)
    const before = JSON.stringify(base)
    hideStats(base)
    expect(JSON.stringify(base)).toBe(before)
  })

  it('the export holds no hidden figures in trip.json', async () => {
    const out = await exportTrip({ trip: withStats(buildSampleTrip(), off), viewerDist: join(dir, 'viewer'), photosDir: join(dir, 'photos'), outDir: join(dir, 'out1'), zip: false })
    const text = readFileSync(join(out.folder, 'trip.json'), 'utf8')
    const l = legs(JSON.parse(text) as Trip)
    expect(l.length).toBeGreaterThan(0)
    expect(text).not.toMatch(/"(durationS|ascentM|descentM|distanceLabel)"/)
    expect(l.every((x: Leg) => x.distanceM === 0)).toBe(true)
  })

  it('the export keeps the figures that were chosen', async () => {
    const out = await exportTrip({ trip: withStats(buildSampleTrip(), { distance: true, duration: true, elevation: true }), viewerDist: join(dir, 'viewer'), photosDir: join(dir, 'photos'), outDir: join(dir, 'out2'), zip: false })
    const l = legs(JSON.parse(readFileSync(join(out.folder, 'trip.json'), 'utf8')) as Trip)
    expect(l.some((x) => x.distanceM > 0 && x.durationS && x.ascentM !== undefined)).toBe(true)
  })

  it('the preview matches the export', async () => {
    const app = createApp({ db: openDb(join(dir, 'data')), dataDir: join(dir, 'data'), token: 't', viewerDist: join(dir, 'viewer') })
    const id = 'prev1'
    await app.request(`/api/trips/${id}`, { method: 'PUT', headers: { 'x-tms-token': 't', 'content-type': 'application/json' }, body: JSON.stringify({ ...withStats(buildSampleTrip(), { ...off, duration: true }), id }) })
    const l = legs((await (await app.request(`/preview/${id}/trip.json`, { headers: { 'x-tms-token': 't' } })).json()) as Trip)
    expect(l.every((x) => x.distanceM === 0 && x.ascentM === undefined)).toBe(true)
    expect(l.some((x) => x.durationS)).toBe(true)
  })
})
