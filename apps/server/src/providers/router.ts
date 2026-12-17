import {
  ascentDescent, greatCircle, haversine, hikeDurationS, pathDistance,
  type Coord, type LegMode, type LngLat
} from '@tms/shared'
import { getJson } from '../http'
import { addElevation } from './elevation'
import { routeTrain } from './train'
import { osrmRoute, valhallaRoute } from './osm-routers'
import type { Settings } from '../settings'

export interface RouteResult {
  source: 'routed' | 'straight'
  provider?: Provider
  coords: Coord[]
  distanceM: number
  durationS?: number
  ascentM?: number
  descentM?: number
  warning?: string
}

export class RoutingError extends Error {}

export type Provider = 'osrm' | 'valhalla' | 'geoapify' | 'ors' | 'overpass'

const GEOAPIFY_MODE: Partial<Record<LegMode, string>> = { car: 'drive', taxi: 'drive', bus: 'bus', walk: 'walk', hike: 'hike', bike: 'bicycle' }
const ORS_PROFILE: Partial<Record<LegMode, string>> = { car: 'driving-car', taxi: 'driving-car', bus: 'driving-car', walk: 'foot-walking', hike: 'foot-hiking', bike: 'cycling-regular' }

async function geoapify(key: string, mode: LegMode, points: LngLat[]): Promise<RouteResult> {
  const wp = points.map((p) => `${p[1]},${p[0]}`).join('|')
  const m = GEOAPIFY_MODE[mode] ?? 'drive'
  const data = await getJson<any>(`https://api.geoapify.com/v1/routing?waypoints=${encodeURIComponent(wp)}&mode=${m}&apiKey=${encodeURIComponent(key)}`)
  const f = data.features?.[0]
  if (!f) throw new RoutingError('Geoapify returned no route')
  const g = f.geometry
  const lines: number[][][] = g.type === 'MultiLineString' ? g.coordinates : [g.coordinates]
  const coords: Coord[] = []
  for (const line of lines) for (const c of line) {
    const last = coords[coords.length - 1]
    if (!last || last[0] !== c[0] || last[1] !== c[1]) coords.push([c[0], c[1]])
  }
  return { source: 'routed', coords, distanceM: f.properties.distance ?? pathDistance(coords), durationS: f.properties.time }
}

async function ors(key: string, mode: LegMode, points: LngLat[]): Promise<RouteResult> {
  const profile = ORS_PROFILE[mode] ?? 'driving-car'
  const data = await getJson<any>(`https://api.openrouteservice.org/v2/directions/${profile}/geojson`, {
    method: 'POST',
    headers: { Authorization: key, 'Content-Type': 'application/json' },
    body: JSON.stringify({ coordinates: points, elevation: mode === 'hike' || mode === 'walk' })
  })
  const f = data.features?.[0]
  if (!f) throw new RoutingError('openrouteservice returned no route')
  const coords = f.geometry.coordinates as Coord[]
  const s = f.properties.summary ?? {}
  return {
    source: 'routed', coords, distanceM: s.distance ?? pathDistance(coords), durationS: s.duration,
    ascentM: f.properties.ascent, descentM: f.properties.descent
  }
}

function pick(mode: LegMode, s: Settings): Provider {
  if (mode === 'hike') return s.routerForHike
  if (mode === 'walk') return s.routerForWalk
  return s.routerForCar
}

const ROAD: LegMode[] = ['car', 'taxi', 'bus']
const FOOT: LegMode[] = ['walk', 'hike']
const BIKE: LegMode[] = ['bike']

/** Free providers that can route this mode, with the key-needing ones last. */
function supports(p: Provider, mode: LegMode): boolean {
  if (p === 'osrm' || p === 'valhalla' || p === 'geoapify' || p === 'ors') return ROAD.includes(mode) || FOOT.includes(mode) || BIKE.includes(mode)
  return false
}

async function viaProvider(mode: LegMode, points: LngLat[], s: Settings): Promise<RouteResult> {
  const preferred = pick(mode, s)
  const order = [...new Set<Provider>([preferred, 'osrm', 'valhalla', 'geoapify', 'ors'])].filter((p) => supports(p, mode))
  const errors: string[] = []
  for (const p of order) {
    try {
      let raw: { coords: Coord[]; distanceM: number; durationS?: number }
      if (p === 'osrm') raw = await osrmRoute(s.osrmUrl, ROAD.includes(mode) ? 'car' : BIKE.includes(mode) ? 'bike' : 'foot', points)
      else if (p === 'valhalla') raw = await valhallaRoute(s.valhallaUrl, ROAD.includes(mode) ? 'auto' : BIKE.includes(mode) ? 'bicycle' : 'pedestrian', points, { hike: mode === 'hike' })
      else if (p === 'geoapify') { if (!s.geoapifyKey) continue; raw = await geoapify(s.geoapifyKey, mode, points) }
      else { if (!s.orsKey) continue; raw = await ors(s.orsKey, mode, points) }
      return { source: 'routed', provider: p, ...raw }
    } catch (e) {
      errors.push(`${p}: ${(e as Error).message}`)
    }
  }
  throw new RoutingError(errors.join('; ') || 'no routing provider available')
}

export function straight(mode: LegMode, points: LngLat[], warning?: string): RouteResult {
  const coords: Coord[] =
    mode === 'flight' && points.length === 2 ? (greatCircle(points[0], points[1]) as Coord[]) : (points as Coord[])
  return { source: 'straight', coords, distanceM: pathDistance(coords), warning }
}

/** Route a leg. Never throws for provider failures: falls back to a straight line and says why. */
export async function routeLeg(
  mode: LegMode,
  points: LngLat[],
  settings: Settings,
  deps: { overpass?: (q: string) => Promise<any> } = {}
): Promise<RouteResult> {
  if (points.length < 2) throw new RoutingError('Need at least two points')
  if (['ferry', 'cablecar', 'flight'].includes(mode)) return straight(mode, points)

  try {
    let res: RouteResult
    if (mode === 'train') {
      if (!deps.overpass) throw new RoutingError('Overpass not available')
      const t = await routeTrain(points, deps.overpass)
      res = { source: 'routed', provider: 'overpass', coords: t.coords, distanceM: t.distanceM }
    } else {
      res = await viaProvider(mode, points, settings)
    }
    if (mode === 'hike' || mode === 'walk') {
      if (res.coords.some((c) => c[2] === undefined)) res.coords = await addElevation(res.coords)
      if (res.ascentM === undefined && res.coords.some((c) => c[2] !== undefined)) {
        const ad = ascentDescent(res.coords)
        res.ascentM = ad.ascent
        res.descentM = ad.descent
      }
      if (mode === 'hike') res.durationS = hikeDurationS(res.distanceM, res.ascentM ?? 0, res.descentM ?? 0)
    }
    return res
  } catch (e) {
    return straight(mode, points, `Could not route (${(e as Error).message}). Showing a straight line; you can draw it by hand.`)
  }
}

void haversine
