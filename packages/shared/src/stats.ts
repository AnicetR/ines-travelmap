import type { Coord, Trip } from './schema'

/**
 * The trip as the customer's site should receive it: figures the owner chose not to show are removed,
 * not just hidden, so they are not sitting in trip.json for anyone to read. Pure: returns a copy.
 */
export function hideStats(trip: Trip): Trip {
  const { distance, duration, elevation } = trip.showStats
  if (distance && duration && elevation) return trip
  return {
    ...trip,
    days: trip.days.map((d) => ({
      ...d,
      items: d.items.map((it) => {
        if (it.type !== 'leg') return it
        const { leg } = it
        const next = { ...leg }
        if (!distance) { next.distanceM = 0; delete next.distanceLabel }
        if (!duration) delete next.durationS
        if (!elevation) {
          delete next.ascentM
          delete next.descentM
          next.path = { ...leg.path, coords: leg.path.coords.map((c) => (c.length > 2 ? ([c[0], c[1]] as Coord) : c)) as typeof leg.path.coords }
        }
        return { type: 'leg' as const, leg: next }
      })
    }))
  }
}
