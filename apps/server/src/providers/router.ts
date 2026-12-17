import {
  ascentDescent, greatCircle, haversine, hikeDurationS, pathDistance,
  type Coord, type LegMode, type LngLat
} from '@tms/shared'
import { getJson } from '../http'
import { addElevation } from './elevation'
import { routeTrain } from './train'
import type { Settings } from '../settings'

export interface RouteResult {
  source: 'routed' | 'straight'
  coords: Coord[]
  distanceM: number
  durationS?: number
  ascentM?: number
  descentM?: number
  warning?: string
}

export class RoutingError extends Error {}

type Provider = 'geoapify' | 'ors'

const GEOAPIFY_MODE: Partial<Record<LegMode, string>> = { car: 'drive', taxi: 'drive', bus: 'bus', walk: 'walk', hike: 'hike' }
const ORS_PROFILE: Partial<Record<LegMode, string>> = { car: 'driving-car', taxi: 'driving-car', bus: 'driving-car', walk: 'foot-walking', hike: 'foot-hiking' }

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

async function viaProvider(mode: LegMode, points: LngLat[], s: Settings): Promise<RouteResult> {
  const order: Provider[] = [pick(mode, s), pick(mode, s) === 'geoapify' ? 'ors' : 'geoapify']
  const errors: string[] = []
  for (const p of order) {
    const key = p === 'geoapify' ? s.geoapifyKey : s.orsKey
    if (!key) { errors.push(`no ${p === 'geoapify' ? 'Geoapify' : 'openrouteservice'} key`); continue }
    try {
      return p === 'geoapify' ? await geoapify(key, mode, points) : await ors(key, mode, points)
    } catch (e) {
      errors.push(`${p}: ${(e as Error).message}`)
    }
  }
  throw new RoutingError(errors.join('; '))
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
      res = { source: 'routed', coords: t.coords, distanceM: t.distanceM }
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
