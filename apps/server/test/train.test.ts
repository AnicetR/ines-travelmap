import { describe, expect, it } from 'vitest'
import { buildRailQuery, routeOnRails } from '../src/providers/train'
import type { RailWay } from '../src/providers/train'

/**
 * A tiny saved Overpass-style response.
 *
 *   A(1) ── 2 ── 3(B)         main line, straight east
 *            \
 *             4 ── 5(C)      branch going north-east
 *   9 ── 10                   disconnected piece, 9 km away
 *   20 ── 21                  continues east after a 400 m gap in the data
 *   30 ── 31                  siding beside A that is not connected to anything
 */
const way = (id: number, pts: [number, number, number][]): RailWay => ({
  id, nodes: pts.map((p) => p[0]), geometry: pts.map((p) => ({ lon: p[1], lat: p[2] }))
})
const ways: RailWay[] = [
  way(100, [[1, 139.0, 35.0], [2, 139.01, 35.0], [3, 139.02, 35.0]]),
  way(101, [[2, 139.01, 35.0], [4, 139.015, 35.005], [5, 139.02, 35.01]]),
  way(102, [[9, 139.1, 35.05], [10, 139.11, 35.05]]),
  way(103, [[20, 139.0245, 35.0], [21, 139.04, 35.0]]),             // ~400 m beyond node 3, not joined (a data gap)
  way(104, [[30, 139.0, 35.0003], [31, 139.0005, 35.0003]])         // a siding next to node 1, not joined
]

describe('train routing', () => {
  it('finds the shortest path along the tracks', () => {
    const r = routeOnRails(ways, [139.0, 35.0], [139.02, 35.0])
    expect(r.coords.map((c) => c[0])).toEqual([139.0, 139.01, 139.02])
    expect(r.distanceM).toBeGreaterThan(1800)
    expect(r.distanceM).toBeLessThan(1900)
  })

  it('follows the branch and snaps nearby points to the tracks', () => {
    const r = routeOnRails(ways, [139.0003, 35.0002], [139.0201, 35.0099])
    expect(r.coords[0]).toEqual([139.0, 35.0])
    expect(r.coords.at(-1)).toEqual([139.02, 35.01])
    expect(r.coords).toContainEqual([139.015, 35.005])
  })

  it('fails when the tracks are not connected', () => {
    expect(() => routeOnRails(ways, [139.0, 35.0], [139.1, 35.05])).toThrow(/not connected/)
  })

  it('bridges a short gap between two track networks', () => {
    const r = routeOnRails(ways, [139.0, 35.0], [139.04, 35.0])
    expect(r.coords[0]).toEqual([139.0, 35.0])
    expect(r.coords.at(-1)).toEqual([139.04, 35.0])
    expect(r.coords).toContainEqual([139.02, 35.0])
  })

  it('does not start on a nearby siding that leads nowhere', () => {
    const r = routeOnRails(ways, [139.0004, 35.0003], [139.02, 35.0])
    expect(r.coords.at(-1)).toEqual([139.02, 35.0])
    expect(r.distanceM).toBeLessThan(2000)
  })

  it('fails when a point is too far from any railway', () => {
    expect(() => routeOnRails(ways, [139.0, 35.0], [139.5, 35.5])).toThrow(/not near a railway/)
  })

  it('only asks for main lines on long legs', () => {
    expect(buildRailQuery([139.0, 35.0], [139.1, 35.1])).not.toContain('usage')
    expect(buildRailQuery([135.0, 34.7], [139.7, 35.7])).toContain('usage')
  })
})
