import createGraph from 'ngraph.graph'
import path from 'ngraph.path'
import { bbox, haversine, pathDistance, type Coord, type LngLat } from '@tms/shared'

export interface RailWay {
  id: number
  nodes: number[]
  geometry: { lat: number; lon: number }[]
}

/** Largest gap (m) between two track networks that is treated as a data error and bridged. */
const BRIDGE_M = 800
/** Candidates this close to the point are preferred over farther ones. */
const SNAP_CLOSE_M = 300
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

  // Connected components, so an endpoint can start from a siding or a different line than the one we want.
  const comp = new Map<number, number>()
  g.forEachNode((n) => {
    if (comp.has(n.id as number)) return
    const stack = [n.id as number]
    comp.set(n.id as number, n.id as number)
    while (stack.length) g.forEachLinkedNode(stack.pop()!, (o) => { if (!comp.has(o.id as number)) { comp.set(o.id as number, n.id as number); stack.push(o.id as number) } }, true)
  })

  /** Nearest node of each component within maxSnapM, nearest first. */
  const candidates = (p: LngLat) => {
    const best = new Map<number, { id: number; d: number }>()
    g.forEachNode((n) => {
      const d = haversine(p, n.data)
      if (d > maxSnapM) return
      const c = comp.get(n.id as number)!
      const cur = best.get(c)
      if (!cur || d < cur.d) best.set(c, { id: n.id as number, d })
    })
    const all = [...best.values()].sort((x, y) => x.d - y.d)
    // A point that is on a line should be routed from that line, not from a distant one that happens to be connected.
    const close = all.filter((c) => c.d <= SNAP_CLOSE_M)
    return (close.length ? close : all).slice(0, 6)
  }
  const A = candidates(from), B = candidates(to)
  if (!A.length) throw new Error('start point is not near a railway')
  if (!B.length) throw new Error('end point is not near a railway')

  const finder = path.aStar(g, {
    distance: (_f, _t, link) => link.data as number,
    heuristic: (f, t) => haversine(f.data as LngLat, t.data as LngLat)
  })
  const shortest = () => {
    let best: { nodes: any[]; cost: number } | undefined
    for (const a of A) for (const b of B) {
      const found = finder.find(a.id, b.id)
      if (!found.length) continue
      const nodes = found.slice().reverse()
      const cost = pathDistance(nodes.map((n) => n.data as LngLat)) + a.d + b.d
      if (!best || cost < best.cost) best = { nodes, cost }
    }
    return best
  }
  let found = shortest()?.nodes ?? []

  if (!found.length) {
    // OSM sometimes leaves a short gap between two track networks (stations, tunnel portals). Bridge near misses, at a penalty.
    const cell = (p: LngLat) => `${Math.floor(p[0] / 0.01)},${Math.floor(p[1] / 0.01)}`
    const grid = new Map<string, number[]>()
    g.forEachNode((n) => { const k = cell(n.data); (grid.get(k) ?? grid.set(k, []).get(k)!).push(n.id as number) })
    const nearestPair = new Map<string, { a: number; b: number; d: number }>()
    g.forEachNode((n) => {
      const [cx, cy] = cell(n.data).split(',').map(Number)
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const m of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
        const ca = comp.get(n.id as number)!, cb = comp.get(m)!
        if (ca >= cb) continue
        const d = haversine(n.data, g.getNode(m)!.data)
        if (d > BRIDGE_M) continue
        const key = `${ca}|${cb}`
        const cur = nearestPair.get(key)
        if (!cur || d < cur.d) nearestPair.set(key, { a: n.id as number, b: m, d })
      }
    })
    for (const { a, b, d } of nearestPair.values()) { g.addLink(a, b, d * 4); g.addLink(b, a, d * 4) }
    found = shortest()?.nodes ?? []
  }
  if (!found.length) throw new Error('the tracks are not connected between these points')
  const coords: Coord[] = found.map((n) => n.data as LngLat) as Coord[]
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
