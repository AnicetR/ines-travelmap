import type { Coord, Day, Leg, LngLat, Place } from './schema'

const R = 6371008.8
const rad = (d: number) => (d * Math.PI) / 180
const deg = (r: number) => (r * 180) / Math.PI

/** Haversine distance in metres. */
export function haversine(a: LngLat | Coord, b: LngLat | Coord): number {
  const dLat = rad(b[1] - a[1])
  const dLng = rad(b[0] - a[0])
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)))
}

export function pathDistance(coords: Coord[]): number {
  let d = 0
  for (let i = 1; i < coords.length; i++) d += haversine(coords[i - 1], coords[i])
  return d
}

/** Cumulative ascent/descent in metres. Small wiggles below `threshold` are ignored. */
export function ascentDescent(coords: Coord[], threshold = 3): { ascent: number; descent: number } {
  let ascent = 0
  let descent = 0
  let ref: number | undefined
  for (const c of coords) {
    const z = c[2]
    if (z === undefined) continue
    if (ref === undefined) { ref = z; continue }
    const diff = z - ref
    if (diff >= threshold) { ascent += diff; ref = z }
    else if (diff <= -threshold) { descent -= diff; ref = z }
  }
  return { ascent: Math.round(ascent), descent: Math.round(descent) }
}

/**
 * Hiking time per DIN 33466, in seconds.
 * Horizontal 4 km/h, ascent 300 m/h, descent 500 m/h.
 * t = min(tH, tV) / 2 + max(tH, tV)
 */
export function hikeDurationS(distanceM: number, ascentM = 0, descentM = 0): number {
  const tH = distanceM / 4000
  const tV = ascentM / 300 + descentM / 500
  const hours = Math.min(tH, tV) / 2 + Math.max(tH, tV)
  return Math.round(hours * 3600)
}

/** Parse GPX track points (no DOM needed, so it also runs in Node tests). */
export function parseGpx(xml: string): Coord[] {
  const out: Coord[] = []
  const re = /<trkpt\b([^>]*)>([\s\S]*?)<\/trkpt>|<trkpt\b([^>]*)\/>/g
  let m: RegExpExecArray | null
  while ((m = re.exec(xml))) {
    const attrs = m[1] ?? m[3] ?? ''
    const lat = /lat\s*=\s*["']([-\d.eE+]+)["']/.exec(attrs)?.[1]
    const lon = /lon\s*=\s*["']([-\d.eE+]+)["']/.exec(attrs)?.[1]
    if (lat === undefined || lon === undefined) continue
    const ele = m[2] ? /<ele>\s*([-\d.eE+]+)\s*<\/ele>/.exec(m[2])?.[1] : undefined
    out.push(ele !== undefined ? [Number(lon), Number(lat), Number(ele)] : [Number(lon), Number(lat)])
  }
  return out
}

/** Points along a great circle, used for flights (and curved on screen). */
export function greatCircle(a: LngLat, b: LngLat, steps = 64): LngLat[] {
  const [lng1, lat1] = [rad(a[0]), rad(a[1])]
  const [lng2, lat2] = [rad(b[0]), rad(b[1])]
  const d =
    2 * Math.asin(Math.sqrt(
      Math.sin((lat2 - lat1) / 2) ** 2 +
      Math.cos(lat1) * Math.cos(lat2) * Math.sin((lng2 - lng1) / 2) ** 2))
  if (d === 0) return [a, b]
  const out: LngLat[] = []
  for (let i = 0; i <= steps; i++) {
    const f = i / steps
    const A = Math.sin((1 - f) * d) / Math.sin(d)
    const B = Math.sin(f * d) / Math.sin(d)
    const x = A * Math.cos(lat1) * Math.cos(lng1) + B * Math.cos(lat2) * Math.cos(lng2)
    const y = A * Math.cos(lat1) * Math.sin(lng1) + B * Math.cos(lat2) * Math.sin(lng2)
    const z = A * Math.sin(lat1) + B * Math.sin(lat2)
    out.push([deg(Math.atan2(y, x)), deg(Math.atan2(z, Math.sqrt(x * x + y * y)))])
  }
  return out
}

export function formatDistance(m: number): string {
  if (m < 1000) return `${Math.round(m / 10) * 10} m`
  const km = m / 1000
  return `${km >= 10 ? Math.round(km) : Math.round(km * 10) / 10} km`
}

export function formatDuration(s: number): string {
  const mins = Math.round(s / 60)
  const h = Math.floor(mins / 60)
  const m = mins % 60
  if (h === 0) return `${m} min`
  return m === 0 ? `${h} h` : `${h} h ${m} min`
}

/** Sum of hike + walk legs unless a leg carries a manual label. Returns a display string or undefined. */
export function dayWalkingLabel(day: Day, override?: string): string | undefined {
  if (override) return override
  let total = 0
  let labelled: string | undefined
  let count = 0
  for (const it of day.items) {
    if (it.type !== 'leg') continue
    if (it.leg.mode !== 'hike' && it.leg.mode !== 'walk') continue
    count++
    total += it.leg.distanceM
    if (it.leg.distanceLabel) labelled = it.leg.distanceLabel
  }
  if (count === 0) return undefined
  if (count === 1 && labelled) return labelled
  return formatDistance(total)
}

export function bbox(points: (LngLat | Coord)[]): [number, number, number, number] | undefined {
  if (!points.length) return undefined
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity
  for (const p of points) {
    w = Math.min(w, p[0]); e = Math.max(e, p[0])
    s = Math.min(s, p[1]); n = Math.max(n, p[1])
  }
  return [w, s, e, n]
}

export function dayPoints(day: Day): Coord[] {
  const pts: Coord[] = []
  for (const it of day.items) {
    if (it.type === 'place') pts.push(it.place.coord)
    else pts.push(...(it.leg.path.coords as Coord[]))
  }
  return pts
}

/** Small stable hash (FNV-1a) used for leg inputHash. */
export function hashString(s: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

export function legInputHash(leg: Pick<Leg, 'mode' | 'via'>, from: LngLat, to: LngLat): string {
  return hashString(JSON.stringify([leg.mode, from, to, leg.via]))
}

/** Pick a point roughly in the middle of a path (for the train icon). */
export function pathMidpoint(coords: Coord[]): LngLat | undefined {
  if (coords.length === 0) return undefined
  const total = pathDistance(coords)
  let acc = 0
  for (let i = 1; i < coords.length; i++) {
    const seg = haversine(coords[i - 1], coords[i])
    if (acc + seg >= total / 2) {
      const f = seg === 0 ? 0 : (total / 2 - acc) / seg
      return [
        coords[i - 1][0] + (coords[i][0] - coords[i - 1][0]) * f,
        coords[i - 1][1] + (coords[i][1] - coords[i - 1][1]) * f
      ]
    }
    acc += seg
  }
  return [coords[0][0], coords[0][1]]
}

/** Google Maps URL that drops a pin at the exact GPS coordinates; needs no key. */
export function googleMapsCoordUrl(coord: LngLat | Coord): string {
  return `https://www.google.com/maps/search/?api=1&query=${coord[1].toFixed(6)},${coord[0].toFixed(6)}`
}

/**
 * Where "Open in Google Maps" goes. An independent marker has no business listing to find by name,
 * so it opens at its GPS coordinates (unless someone typed their own link). Other places search by name.
 */
export function placeMapsUrl(p: Pick<Place, 'name' | 'coord' | 'independent' | 'googleMapsUrl'>): string {
  if (p.independent && (!p.googleMapsUrl || p.googleMapsUrl === googleMapsUrl(p.name))) return googleMapsCoordUrl(p.coord)
  return p.googleMapsUrl || googleMapsUrl(p.name)
}

/** Google Maps search URL; needs no key. */
export function googleMapsUrl(name: string, placeId?: string): string {
  const q = encodeURIComponent(name)
  return `https://www.google.com/maps/search/?api=1&query=${q}${placeId ? `&query_place_id=${encodeURIComponent(placeId)}` : ''}`
}
