import { describe, expect, it } from 'vitest'
import { mergeBilingual, searchPlaces } from '../src/providers/photon'
import type { SearchResult } from '../src/providers/photon'

const r = (name: string, osmRef: string, extra: Partial<SearchResult> = {}): SearchResult =>
  ({ name, coord: [139.1, 35.2], kind: 'station', osmRef, ...extra })

describe('bilingual place search', () => {
  it('pairs the English and Japanese name of the same OSM object', () => {
    const out = mergeBilingual([r('Hakone-Yumoto Station', 'way/1')], [r('箱根湯本駅', 'way/1')])
    expect(out).toHaveLength(1)
    expect(out[0].name).toBe('Hakone-Yumoto Station')
    expect(out[0].nameLocal).toBe('箱根湯本駅')
  })

  it('keeps hits that only one language found, without duplicating', () => {
    const out = mergeBilingual([r('Mount Fuji', 'node/2')], [r('富士山', 'node/2'), r('富士山駅', 'node/3')])
    expect(out.map((x) => x.name)).toEqual(['Mount Fuji', '富士山駅'])
    expect(out[0].nameLocal).toBe('富士山')
    expect(out[1].nameLocal).toBeUndefined()
  })

  it('does not set a local name when both are identical', () => {
    const out = mergeBilingual([r('ハコネ薬局', 'node/4')], [r('ハコネ薬局', 'node/4')])
    expect(out[0].nameLocal).toBeUndefined()
  })

  it('asks Photon twice (en + default) and merges, for an English or a Japanese query', async () => {
    const calls: string[] = []
    const orig = globalThis.fetch
    globalThis.fetch = (async (url: string) => {
      calls.push(String(url))
      const en = String(url).includes('lang=en')
      return new Response(JSON.stringify({ features: [{
        geometry: { coordinates: [139.1, 35.2] },
        properties: { name: en ? 'Hakone-Yumoto Station' : '箱根湯本駅', osm_type: 'W', osm_id: 235933667, osm_key: 'building', osm_value: 'train_station' }
      }] }))
    }) as typeof fetch
    try {
      for (const q of ['Hakone-Yumoto Station', '箱根湯本駅']) {
        const out = await searchPlaces('https://photon.example', q)
        expect(out[0]).toMatchObject({ name: 'Hakone-Yumoto Station', nameLocal: '箱根湯本駅', kind: 'station', osmRef: 'way/235933667' })
      }
      expect(calls.filter((c) => c.includes('lang=en'))).toHaveLength(2)
      expect(calls.filter((c) => c.includes('lang=default'))).toHaveLength(2)
    } finally { globalThis.fetch = orig }
  })
})
