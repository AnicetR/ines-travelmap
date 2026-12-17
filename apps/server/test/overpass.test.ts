import { afterEach, describe, expect, it } from 'vitest'
import { interpreterUrl, overpass, overpassMessage } from '../src/providers/overpass'
import { buildNearbyQuery } from '../src/providers/nearby'
import { buildRailQuery } from '../src/providers/train'

const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch })

const html = (msg: string) => `<?xml version="1.0"?><!DOCTYPE html><html><body><p>The data included in this document is from www.openstreetmap.org.</p><p><strong style="color:#FF0000">Error</strong>: ${msg}</p></body></html>`

describe('overpass client', () => {
  it('adds /interpreter to a server base address', () => {
    expect(interpreterUrl('https://maps.vk.com/osm/tools/overpass/api/')).toBe('https://maps.vk.com/osm/tools/overpass/api/interpreter')
    expect(interpreterUrl('https://overpass-api.de/api')).toBe('https://overpass-api.de/api/interpreter')
    expect(interpreterUrl('https://overpass-api.de/api/interpreter')).toBe('https://overpass-api.de/api/interpreter')
  })

  it('reads the real error out of an HTML error page', () => {
    expect(overpassMessage(html('runtime error: open64: 2 No such file or directory /opt/osm/db//osm3s_osm_base'))).toMatch(/^Error: runtime error: open64/)
  })

  it('falls through HTML errors to the next server and reports why when all fail', async () => {
    const seen: string[] = []
    globalThis.fetch = (async (u: string) => {
      seen.push(String(u))
      if (String(u).includes('openstreetmap.fr')) return new Response(JSON.stringify({ elements: [{ id: 1 }] }))
      return new Response(html('runtime error: database down'), { status: 200 })
    }) as typeof fetch
    expect(await overpass('https://maps.vk.com/osm/tools/overpass/api/', 'x')).toEqual({ elements: [{ id: 1 }] })
    expect(seen[0]).toBe('https://maps.vk.com/osm/tools/overpass/api/interpreter')

    globalThis.fetch = (async () => new Response(html('runtime error: database down'), { status: 200 })) as typeof fetch
    await expect(overpass('https://overpass-api.de/api/interpreter', 'x')).rejects.toThrow(/No Overpass server answered \(overpass-api\.de: Error: runtime error: database down/)
  })

  it('builds queries that keep the standard Overpass QL shape', () => {
    const n = buildNearbyQuery([138.65, 35.48], 1500, ['lodging', 'onsen'])
    expect(n).toMatch(/^\[out:json\]\[timeout:\d+\];\(.*\);out center tags \d+;$/)
    expect(n).toContain('nwr["tourism"~"^(hotel|guest_house|hostel|motel|alpine_hut|camp_site|chalet)$"]["name"](around:1500,35.48,138.65);')
    expect(n).toContain('nwr["natural"="hot_spring"]["name"](around:1500,35.48,138.65);')
    expect(buildRailQuery([139.1, 35.2], [139.7, 35.7])).toMatch(/^\[out:json\]\[timeout:\d+\];way\["railway"~"[^"]+"\](\["usage"~"[^"]+"\])?\(-?[\d.]+,-?[\d.]+,-?[\d.]+,-?[\d.]+\);out geom;$/)
  })
})
