import { afterEach, describe, expect, it } from 'vitest'
import {
  PLACE_TYPES, PLACE_KINDS, classifyTags, kindColors, kindFromMainTag, kindLabels, overpassFilters, photonTags, pinSvg, typeMatches
} from '@tms/shared'
import { buildNameSearchQuery, buildNearbyQuery, overpassRegex, parseNearby, searchByType } from '../src/providers/nearby'

const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch })

describe('place type catalog', () => {
  it('gives every type a kind that has a colour, a label and a pin', () => {
    for (const t of PLACE_TYPES) {
      expect(PLACE_KINDS).toContain(t.kind)
      expect(kindColors[t.kind]).toMatch(/^#[0-9a-f]{6}$/i)
      expect(kindLabels[t.kind]).toBeTruthy()
      expect(pinSvg(t.kind)).toContain('<path')
    }
    for (const k of PLACE_KINDS) expect(pinSvg(k).length).toBeGreaterThan(200)
  })

  it('covers transport, lodging, food, sights and services', () => {
    const ids = PLACE_TYPES.map((t) => t.id)
    expect(ids).toEqual(expect.arrayContaining(['train', 'bus', 'ferry', 'cablecar', 'airport', 'taxi', 'rental', 'trailhead', 'lodging', 'restaurant', 'viewpoint', 'onsen', 'shop', 'atm', 'medical', 'toilets', 'info']))
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('classifies OSM tags', () => {
    expect(classifyTags({ highway: 'bus_stop', name: 'x' })?.id).toBe('bus')
    expect(classifyTags({ amenity: 'bus_station' })?.kind).toBe('busstop')
    expect(classifyTags({ amenity: 'ferry_terminal' })?.kind).toBe('port')
    expect(classifyTags({ railway: 'halt' })?.kind).toBe('station')
    expect(classifyTags({ railway: 'tram_stop' })?.id).toBe('train')
    expect(classifyTags({ aerialway: 'station' })?.kind).toBe('cablecar')
    expect(classifyTags({ amenity: 'place_of_worship', religion: 'christian' })).toBeUndefined()
    expect(classifyTags({ amenity: 'place_of_worship', religion: 'shinto' })?.kind).toBe('shrine')
    expect(classifyTags({ tourism: 'information', information: 'office' })?.kind).toBe('info')
    expect(classifyTags({ tourism: 'information', information: 'guidepost' })).toBeUndefined()
    // only among the chosen types
    expect(classifyTags({ railway: 'station' }, ['bus'])).toBeUndefined()
    expect(typeMatches(PLACE_TYPES.find((t) => t.id === 'onsen')!, { natural: 'hot_spring' })).toBe(true)
  })

  it('guesses the kind of a search result from its main tag', () => {
    expect(kindFromMainTag('railway', 'station')).toBe('station')
    expect(kindFromMainTag('building', 'train_station')).toBe('station')
    expect(kindFromMainTag('highway', 'bus_stop')).toBe('busstop')
    expect(kindFromMainTag('amenity', 'ferry_terminal')).toBe('port')
    expect(kindFromMainTag('aeroway', 'aerodrome')).toBe('airport')
    expect(kindFromMainTag('shop', 'bakery')).toBe('shop')
    expect(kindFromMainTag('amenity', 'cafe')).toBe('cafe')
    expect(kindFromMainTag('tourism', 'information')).toBe('info')
    expect(kindFromMainTag('natural', 'bay')).toBe('custom')
  })

  it('writes Overpass filters and Photon tags from the same rules', () => {
    const shrine = PLACE_TYPES.find((t) => t.id === 'shrine')!
    expect(overpassFilters(shrine)).toEqual(['["amenity"="place_of_worship"]["religion"~"^(shinto|buddhist)$"]'])
    expect(photonTags(PLACE_TYPES.find((t) => t.id === 'bus')!)).toEqual(['highway:bus_stop', 'amenity:bus_station'])
  })
})

describe('Nearby and type search', () => {
  it('queries every rule of every chosen type, and does not require a name for toilets and taxi stands', () => {
    const q = buildNearbyQuery([138.65, 35.48], 3000, ['bus', 'ferry', 'toilets'])
    expect(q).toContain('nwr["highway"="bus_stop"]["name"](around:3000,35.48,138.65);')
    expect(q).toContain('nwr["amenity"="bus_station"]["name"](around:3000,35.48,138.65);')
    expect(q).toContain('nwr["amenity"="ferry_terminal"]["name"](around:3000,35.48,138.65);')
    expect(q).toContain('nwr["amenity"="toilets"](around:3000,35.48,138.65);')
    expect(q).not.toContain('"toilets"]["name"]')
  })

  it('parses results: types, English and Japanese names, unnamed amenities, no duplicates', () => {
    const els = [
      { type: 'node', id: 1, lat: 35.5, lon: 138.7, tags: { highway: 'bus_stop', name: '本栖湖', 'name:en': 'Lake Motosu' } },
      { type: 'node', id: 2, lat: 35.5, lon: 138.7, tags: { amenity: 'toilets' } },
      { type: 'way', id: 3, center: { lat: 35.51, lon: 138.71 }, tags: { amenity: 'ferry_terminal', name: 'Kojiri Pier' } },
      { type: 'node', id: 4, lat: 35.5, lon: 138.7, tags: { highway: 'bus_stop' } },            // unnamed bus stop: skipped
      { type: 'node', id: 1, lat: 35.5, lon: 138.7, tags: { highway: 'bus_stop', name: '本栖湖' } } // duplicate
    ]
    const r = parseNearby({ elements: els }, [138.7, 35.5], ['bus', 'ferry', 'toilets'])
    expect(r.map((x) => [x.name, x.kind, x.category])).toEqual([
      ['Lake Motosu', 'busstop', 'bus'], ['Toilets', 'toilets', 'toilets'], ['Kojiri Pier', 'port', 'ferry']
    ])
    expect(r[0].nameLocal).toBe('本栖湖')
    expect(r[2].nameLocal).toBeUndefined()
  })

  it('keeps one of the many bus bays of a station, but not same-named places that are far apart', () => {
    const bay = (id: number, lng: number) => ({ type: 'node', id, lat: 35.5, lon: lng, tags: { highway: 'bus_stop', name: 'Kawaguchiko Station' } })
    const r = parseNearby({ elements: [bay(1, 138.7677), bay(2, 138.7679), bay(3, 138.7681), bay(4, 138.8)] }, [138.7677, 35.5], ['bus'])
    expect(r.map((x) => x.osmRef)).toEqual(['node/1', 'node/4'])
  })

  it('searches by name inside a type, in English or Japanese, with the text safely escaped', () => {
    const q = buildNameSearchQuery('Motosu', [138.6, 35.4], 60000, ['bus'])
    expect(q).toContain('nwr["highway"="bus_stop"][~"^name(:en|:ja)?$"~"Motosu",i](around:60000,35.4,138.6);')
    expect(overpassRegex('St. "Anne" (north)')).toBe('St\\\\. \\"Anne\\" \\\\(north\\\\)')
    expect(buildNameSearchQuery('本栖', [138.6, 35.4], 1000, ['bus'])).toContain('~"本栖",i')
  })

  it('runs the type search through Overpass and returns nearest first', async () => {
    let body = ''
    globalThis.fetch = (async (_u: string, init: RequestInit) => {
      body = String(init.body)
      return new Response(JSON.stringify({ elements: [
        { type: 'node', id: 9, lat: 35.45, lon: 138.6, tags: { highway: 'bus_stop', name: 'Motosu Station', 'name:ja': '本栖駅' } },
        { type: 'node', id: 8, lat: 35.41, lon: 138.6, tags: { highway: 'bus_stop', name: 'Motosu Bridge' } }
      ] }))
    }) as typeof fetch
    const r = await searchByType('https://example.org/api/interpreter', 'Motosu', [138.6, 35.4], ['bus'])
    expect(decodeURIComponent(body)).toContain('highway')
    expect(r.map((x) => x.name)).toEqual(['Motosu Bridge', 'Motosu Station'])
    expect(r[1].nameLocal).toBe('本栖駅')
  })
})
