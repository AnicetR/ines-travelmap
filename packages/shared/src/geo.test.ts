import { describe, expect, it } from 'vitest'
import { ascentDescent, dayWalkingLabel, formatDistance, formatDuration, haversine, hikeDurationS, parseGpx, pathMidpoint, googleMapsUrl, placeMapsUrl } from './geo'
import { buildSampleTrip } from './sample'

describe('geo helpers', () => {
  it('computes haversine distance', () => {
    // Tokyo Station to Shinjuku Station is about 6.1 km
    const d = haversine([139.7671, 35.6812], [139.7005, 35.6896])
    expect(d).toBeGreaterThan(6000)
    expect(d).toBeLessThan(6400)
    expect(haversine([1, 1], [1, 1])).toBe(0)
  })

  it('sums ascent and descent, ignoring small noise', () => {
    const c = [[0, 0, 100], [0, 0, 101], [0, 0, 150], [0, 0, 120], [0, 0, 160]] as [number, number, number][]
    expect(ascentDescent(c)).toEqual({ ascent: 90, descent: 30 })
  })

  it('estimates hike time with DIN 33466', () => {
    // 10 km, 600 m up, 600 m down: tH = 2.5 h, tV = 2 + 1.2 = 3.2 h → 2.5/2 + 3.2 = 4.45 h
    expect(hikeDurationS(10000, 600, 600)).toBe(Math.round(4.45 * 3600))
    // flat 8 km: tH = 2 h, tV = 0 → 2 h
    expect(hikeDurationS(8000)).toBe(7200)
  })

  it('parses GPX track points with and without elevation', () => {
    const gpx = `<gpx><trk><trkseg>
      <trkpt lat="35.5" lon="138.7"><ele>812.5</ele></trkpt>
      <trkpt lon="138.71" lat="35.51"><ele>820</ele></trkpt>
      <trkpt lat="35.52" lon="138.72"/>
    </trkseg></trk></gpx>`
    const pts = parseGpx(gpx)
    expect(pts).toEqual([[138.7, 35.5, 812.5], [138.71, 35.51, 820], [138.72, 35.52]])
  })

  it('formats distance and duration', () => {
    expect(formatDistance(850)).toBe('850 m')
    expect(formatDistance(10400)).toBe('10 km')
    expect(formatDistance(2340)).toBe('2.3 km')
    expect(formatDuration(5400)).toBe('1 h 30 min')
    expect(formatDuration(2700)).toBe('45 min')
  })

  it('finds a path midpoint', () => {
    const m = pathMidpoint([[0, 0], [0, 2]])!
    expect(m[1]).toBeCloseTo(1, 3)
  })

  it('labels day walking distance, with manual override', () => {
    const trip = buildSampleTrip()
    expect(dayWalkingLabel(trip.days[0])).toMatch(/km|m$/)
    expect(dayWalkingLabel(trip.days[0], '10km')).toBe('10km')
    expect(dayWalkingLabel(trip.days[1])).toBeDefined()
  })
})

describe('placeMapsUrl', () => {
  const base = { name: 'Rest stop', coord: [139.123456789, 35.987654321] as [number, number] }
  it('opens an independent marker at its GPS coordinates, unless a custom link was typed', () => {
    expect(placeMapsUrl({ ...base, independent: true })).toBe('https://www.google.com/maps/search/?api=1&query=35.987654,139.123457')
    expect(placeMapsUrl({ ...base, independent: true, googleMapsUrl: googleMapsUrl('Rest stop') })).toContain('query=35.987654,139.123457')
    expect(placeMapsUrl({ ...base, independent: true, googleMapsUrl: 'https://maps.app.goo.gl/x' })).toBe('https://maps.app.goo.gl/x')
  })
  it('keeps searching by name for ordinary places', () => {
    expect(placeMapsUrl(base)).toBe(googleMapsUrl('Rest stop'))
  })
})
