import { pathDistance, type Coord, type LngLat } from '@tms/shared'
import { getJson } from '../http'
import { decodePolyline } from './polyline'
import { fossgisThrottle, type Throttle } from './throttle'

export interface RawRoute {
  coords: Coord[]
  distanceM: number
  durationS?: number
}

/** OSRM on routing.openstreetmap.de: car, bike and foot profiles, no key. */
export async function osrmRoute(
  baseUrl: string, profile: 'car' | 'bike' | 'foot', points: LngLat[], throttle: Throttle = fossgisThrottle
): Promise<RawRoute> {
  const coords = points.map((p) => `${p[0]},${p[1]}`).join(';')
  const url = `${baseUrl.replace(/\/$/, '')}/routed-${profile}/route/v1/driving/${coords}?overview=full&geometries=geojson&steps=false`
  const data = await throttle.run(() => getJson<any>(url))
  if (data.code !== 'Ok' || !data.routes?.[0]) throw new Error(`OSRM: ${data.message ?? data.code ?? 'no route'}`)
  const r = data.routes[0]
  const line = r.geometry.coordinates as Coord[]
  return { coords: line, distanceM: r.distance ?? pathDistance(line), durationS: r.duration }
}

/** Valhalla on valhalla1.openstreetmap.de. Pedestrian costing prefers footpaths and can favour hills for hikes. */
export async function valhallaRoute(
  baseUrl: string, costing: 'auto' | 'bicycle' | 'pedestrian', points: LngLat[], opts: { hike?: boolean } = {}, throttle: Throttle = fossgisThrottle
): Promise<RawRoute> {
  const body = {
    // via points are "through" so they shape the path without splitting it into separate legs
    locations: points.map((p, i) => ({ lon: p[0], lat: p[1], type: i === 0 || i === points.length - 1 ? 'break' : 'through' })),
    costing,
    ...(costing === 'pedestrian'
      ? { costing_options: { pedestrian: { use_hills: opts.hike ? 0.8 : 0.3, use_tracks: 0.8, walking_speed: 4.5 } } }
      : {}),
    directions_options: { units: 'kilometers' }
  }
  const data = await throttle.run(() => getJson<any>(`${baseUrl.replace(/\/$/, '')}/route`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  }))
  const legs = data.trip?.legs as { shape: string }[] | undefined
  if (!legs?.length) throw new Error(`Valhalla: ${data.error ?? 'no route'}`)
  const coords: Coord[] = []
  for (const l of legs) for (const c of decodePolyline(l.shape)) {
    const last = coords[coords.length - 1]
    if (!last || last[0] !== c[0] || last[1] !== c[1]) coords.push(c)
  }
  const s = data.trip.summary
  return { coords, distanceM: s.length * 1000, durationS: s.time }
}
