import { afterEach, describe, expect, it } from 'vitest'
import { createThrottle } from '../src/providers/throttle'
import { decodePolyline } from '../src/providers/polyline'
import { osrmRoute, valhallaRoute } from '../src/providers/osm-routers'
import { routeLeg } from '../src/providers/router'
import { fossgisThrottle } from '../src/providers/throttle'
import { SettingsSchema } from '../src/settings'

/** Encode like Valhalla (precision 6) so the decoder is tested against known input. */
function encode(points: [number, number][], precision = 6): string {
  const f = 10 ** precision
  let pl = 0, pg = 0, out = ''
  const enc = (v: number) => {
    v = v < 0 ? ~(v << 1) : v << 1
    let s = ''
    while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5 }
    return s + String.fromCharCode(v + 63)
  }
  for (const [lng, lat] of points) {
    const la = Math.round(lat * f), lg = Math.round(lng * f)
    out += enc(la - pl) + enc(lg - pg)
    pl = la; pg = lg
  }
  return out
}

function fakeClock() {
  let t = 0
  const sleeps: number[] = []
  return { clock: { now: () => t, sleep: async (ms: number) => { sleeps.push(ms); t += ms } }, sleeps, tick: (ms: number) => (t += ms) }
}

describe('throttle', () => {
  it('waits 1.5 s between requests, counted from when the previous one finished', async () => {
    const f = fakeClock()
    const th = createThrottle(1500, f.clock)
    const starts: number[] = []
    const job = () => th.run(async () => { starts.push(f.clock.now()); f.tick(400) }) // each request takes 400 ms
    await Promise.all([job(), job(), job()])
    expect(starts).toEqual([0, 400 + 1500, 400 + 1500 + 400 + 1500])
    expect(f.sleeps).toEqual([1500, 1500])
  })

  it('does not wait at all for the first request, or after a long idle period', async () => {
    const f = fakeClock()
    const th = createThrottle(1500, f.clock)
    await th.run(async () => 1)
    f.tick(10_000)
    await th.run(async () => 2)
    expect(f.sleeps).toEqual([])
  })

  it('keeps the queue moving after a failed request, and still waits', async () => {
    const f = fakeClock()
    const th = createThrottle(1500, f.clock)
    const a = th.run(async () => { throw new Error('boom') })
    const b = th.run(async () => 'ok')
    await expect(a).rejects.toThrow('boom')
    await expect(b).resolves.toBe('ok')
    expect(f.sleeps).toEqual([1500])
  })

  it('runs requests one at a time, in order', async () => {
    const th = createThrottle(0)
    const order: string[] = []
    await Promise.all(['a', 'b', 'c'].map((n) => th.run(async () => { order.push(n + '1'); await new Promise((r) => setTimeout(r, 5)); order.push(n + '2') })))
    expect(order).toEqual(['a1', 'a2', 'b1', 'b2', 'c1', 'c2'])
  })

  it('shares one 1.5 s queue between OSRM and Valhalla', () => {
    expect(fossgisThrottle.gapMs).toBe(1500)
  })
})

describe('polyline', () => {
  it('decodes a Valhalla-style (precision 6) polyline', () => {
    const pts: [number, number][] = [[138.8003, 35.499], [138.801, 35.5013], [138.79, 35.49]]
    const out = decodePolyline(encode(pts))
    out.forEach((p, i) => { expect(p[0]).toBeCloseTo(pts[i][0], 5); expect(p[1]).toBeCloseTo(pts[i][1], 5) })
  })
})

const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch; fossgisThrottle.gapMs = 1500 })

const instant = createThrottle(0)
const J = (o: unknown) => new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } })

describe('OSM routers', () => {
  it('calls OSRM with lng,lat pairs and the right profile', async () => {
    let url = ''
    globalThis.fetch = (async (u: string) => { url = String(u); return J({ code: 'Ok', routes: [{ distance: 6061, duration: 729, geometry: { coordinates: [[139.1, 35.2], [139.2, 35.3]] } }] }) }) as typeof fetch
    const r = await osrmRoute('https://osrm.example/', 'foot', [[139.1, 35.2], [139.2, 35.3]], instant)
    expect(url).toBe('https://osrm.example/routed-foot/route/v1/driving/139.1,35.2;139.2,35.3?overview=full&geometries=geojson&steps=false')
    expect(r).toMatchObject({ distanceM: 6061, durationS: 729 })
    expect(r.coords).toHaveLength(2)
  })

  it('reports an OSRM error cleanly', async () => {
    globalThis.fetch = (async () => J({ code: 'NoRoute', message: 'Impossible route' })) as typeof fetch
    await expect(osrmRoute('https://osrm.example', 'car', [[0, 0], [1, 1]], instant)).rejects.toThrow(/Impossible route/)
  })

  it('calls Valhalla, treating via points as "through", and joins legs', async () => {
    let body: any
    globalThis.fetch = (async (_u: string, init: RequestInit) => {
      body = JSON.parse(String(init.body))
      return J({ trip: { summary: { length: 0.865, time: 950 }, legs: [
        { shape: encode([[138.8003, 35.499], [138.8005, 35.5]]) },
        { shape: encode([[138.8005, 35.5], [138.801, 35.5013]]) }
      ] } })
    }) as typeof fetch
    const r = await valhallaRoute('https://valhalla.example', 'pedestrian', [[138.8003, 35.499], [138.8005, 35.5], [138.801, 35.5013]], { hike: true }, instant)
    expect(body.locations.map((l: any) => l.type)).toEqual(['break', 'through', 'break'])
    expect(body.costing).toBe('pedestrian')
    expect(r.distanceM).toBeCloseTo(865, 0)
    expect(r.coords).toHaveLength(3) // the shared point between legs is not duplicated
  })
})

describe('routeLeg without any key', () => {
  const settings = SettingsSchema.parse({})

  it('routes a car leg with OSRM by default, no key needed', async () => {
    fossgisThrottle.gapMs = 0
    const urls: string[] = []
    globalThis.fetch = (async (u: string) => { urls.push(String(u)); return J({ code: 'Ok', routes: [{ distance: 5000, duration: 600, geometry: { coordinates: [[139.1, 35.2], [139.15, 35.25], [139.2, 35.3]] } }] }) }) as typeof fetch
    const r = await routeLeg('car', [[139.1, 35.2], [139.2, 35.3]], settings)
    expect(r).toMatchObject({ source: 'routed', provider: 'osrm', distanceM: 5000 })
    expect(urls[0]).toContain('routed-car')
  })

  it('falls back to Valhalla when OSRM fails', async () => {
    fossgisThrottle.gapMs = 0
    globalThis.fetch = (async (u: string) => {
      if (String(u).includes('routing.openstreetmap.de')) return new Response('down', { status: 503 })
      return J({ trip: { summary: { length: 5, time: 600 }, legs: [{ shape: encode([[139.1, 35.2], [139.2, 35.3]]) }] } })
    }) as typeof fetch
    const r = await routeLeg('car', [[139.1, 35.2], [139.2, 35.3]], settings)
    expect(r.provider).toBe('valhalla')
  })

  it('uses a straight line with an explanation when every router fails', async () => {
    fossgisThrottle.gapMs = 0
    globalThis.fetch = (async () => new Response('down', { status: 503 })) as typeof fetch
    const r = await routeLeg('car', [[139.1, 35.2], [139.2, 35.3]], settings)
    expect(r.source).toBe('straight')
    expect(r.warning).toMatch(/osrm.*valhalla/s)
  })
})
