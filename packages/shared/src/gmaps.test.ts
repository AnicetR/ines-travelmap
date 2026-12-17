import { describe, expect, it } from 'vitest'
import { kindFromCategory, parseGoogleMapsUrl } from './gmaps'

const SAMPLE = 'https://www.google.com/maps/place/Chikuzen-Daibu+Station/@33.5743622,130.6245297,13z/data=!4m6!3m5!1s0x3541820f4b53198f:0xef85beca08e38dfe!8m2!3d33.590144!4d130.6295629!16s%2Fm%2F0ds38rs?entry=ttu&g_ep=EgoyMDI2MTIxNS4wIKXMDSoASAFQAw%3D%3D'

describe('Google Maps links', () => {
  it('reads the name, the exact pin and the feature id from a place link', () => {
    const p = parseGoogleMapsUrl(SAMPLE)!
    expect(p.name).toBe('Chikuzen-Daibu Station')
    // the pin (!3d!4d), not the map centre (@…,13z)
    expect(p.coord).toEqual([130.6295629, 33.590144])
    expect(p.exact).toBe(true)
    expect(p.ftid).toBe('0x3541820f4b53198f:0xef85beca08e38dfe')
    expect(p.short).toBe(false)
  })

  it('falls back to the map centre, then to q=lat,lng', () => {
    expect(parseGoogleMapsUrl('https://www.google.com/maps/place/Foo/@35.1,139.2,15z')).toMatchObject({ coord: [139.2, 35.1], exact: false })
    expect(parseGoogleMapsUrl('https://www.google.com/maps/search/?api=1&query=35.5%2C138.7')).toMatchObject({ coord: [138.7, 35.5], exact: true })
    expect(parseGoogleMapsUrl('https://maps.google.co.jp/maps?q=35.5,138.7')).toMatchObject({ coord: [138.7, 35.5] })
  })

  it('decodes Japanese names and keeps coordinates-only place links nameless', () => {
    expect(parseGoogleMapsUrl('https://www.google.com/maps/place/%E7%AD%91%E5%89%8D%E5%A4%A7%E5%88%86%E9%A7%85/@33.5,130.6,17z')?.name).toBe('筑前大分駅')
    expect(parseGoogleMapsUrl('https://www.google.com/maps/place/33.59,130.62')?.name).toBeUndefined()
  })

  it('flags short links and refuses anything else', () => {
    expect(parseGoogleMapsUrl('https://maps.app.goo.gl/AbCdEf123')).toMatchObject({ short: true })
    expect(parseGoogleMapsUrl('https://example.com/maps/place/x')).toBeUndefined()
    expect(parseGoogleMapsUrl('https://www.google.com/search?q=maps')).toBeUndefined()
    expect(parseGoogleMapsUrl('not a url')).toBeUndefined()
  })

  it('maps Google categories to place kinds', () => {
    expect(kindFromCategory('Train station')).toBe('station')
    expect(kindFromCategory('Ryokan')).toBe('ryokan')
    expect(kindFromCategory('Hotel')).toBe('lodging')
    expect(kindFromCategory('Ramen restaurant')).toBe('restaurant')
    expect(kindFromCategory('Hot spring')).toBe('onsen')
    expect(kindFromCategory('Shinto shrine')).toBe('shrine')
    expect(kindFromCategory('Bus stop')).toBe('busstop')
    expect(kindFromCategory('Something odd')).toBe('custom')
    expect(kindFromCategory(undefined)).toBe('custom')
  })
})
