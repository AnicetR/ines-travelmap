import createGraph from 'ngraph.graph'
import path from 'ngraph.path'
import { bbox, haversine, pathDistance, type Coord, type LngLat } from '@tms/shared'

export interface RailWay {
  id: number
  nodes: number[]
  geometry: { lat: number; lon: number }[]
}

const RAIL = 'rail|light_rail|narrow_gauge|subway|monorail'

export function buildRailQuery(a: LngLat, b: LngLat): string {
  const [w, s, e, n] = bbox([a, b])!
  const padLng = Math.max((e - w) * 0.2, 0.02)
  const padLat = Math.max((n - s) * 0.2, 0.02)
  const long = haversine(a, b) > 150_000
  const usage = long ? '["usage"~"^(main|high_speed)$"]' : ''
  return `[out:json][timeout:60];way["railway"~"^(${RAIL})$"]${usage}(${(s - padLat).toFixed(5)},${(w - padLng).toFixed(5)},${(n + padLat).toFixed(5)},${(e + padLng).toFixed(5)});out geom;`
}

/** Shortest path along rail ways between the two points (snapped to the nearest rail node). */
export function routeOnRails(ways: RailWay[], from: LngLat, to: LngLat, maxSnapM = 2000): { coords: Coord[]; distanceM: number } {
  const g = createGraph<LngLat, number>()
  for (const w of ways) {
    if (!w.geometry || w.geometry.length !== w.nodes.length) continue
    for (let i = 0; i < w.nodes.length; i++) {
      const p: LngLat = [w.geometry[i].lon, w.geometry[i].lat]
      if (!g.hasNode(w.nodes[i])) g.addNode(w.nodes[i], p)
      if (i > 0) {
        const prev = g.getNode(w.nodes[i - 1])!.data
        const d = haversine(prev, p)
        g.addLink(w.nodes[i - 1], w.nodes[i], d)
        g.addLink(w.nodes[i], w.nodes[i - 1], d)
      }
    }
  }
  if (g.getNodesCount() === 0) throw new Error('no rail tracks found in this area')

  const nearest = (p: LngLat) => {
    let best: { id: number | string; d: number } | undefined
    g.forEachNode((n) => {
      const d = haversine(p, n.data)
      if (!best || d < best.d) best = { id: n.id as number, d }
    })
    return best!
  }
  const a = nearest(from), b = nearest(to)
  if (a.d > maxSnapM) throw new Error('start point is not near a railway')
  if (b.d > maxSnapM) throw new Error('end point is not near a railway')

  const finder = path.aStar(g, {
    distance: (_f, _t, link) => link.data as number,
    heuristic: (f, t) => haversine(f.data as LngLat, t.data as LngLat)
  })
  const found = finder.find(a.id, b.id)
  if (!found.length) throw new Error('the tracks are not connected between these points')
  const coords: Coord[] = found.reverse().map((n) => n.data as LngLat) as Coord[]
  return { coords, distanceM: pathDistance(coords) }
}

export async function routeTrain(points: LngLat[], overpass: (q: string) => Promise<{ elements: any[] }>) {
  const from = points[0], to = points[points.length - 1]
  const data = await overpass(buildRailQuery(from, to))
  const ways = (data.elements ?? []).filter((e) => e.type === 'way') as RailWay[]
  // via points: route consecutive pairs and join
  const all: Coord[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const seg = routeOnRails(ways, points[i], points[i + 1], i === 0 || i === points.length - 2 ? 2000 : 5000)
    all.push(...(all.length ? seg.coords.slice(1) : seg.coords))
  }
  return { coords: all, distanceM: pathDistance(all) }
}
