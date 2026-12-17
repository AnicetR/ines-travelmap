import type { Coord, Place, Trip } from './schema'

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

/** Places whose address the owner chose not to show lose it, so it is not sitting in trip.json. Pure: returns a copy. */
export function hideAddresses(trip: Trip): Trip {
  const hide = (p: Place): Place => {
    if (!p.hideAddress || p.address === undefined) return p
    const { address, ...rest } = p
    return rest
  }
  return {
    ...trip,
    days: trip.days.map((d) => ({ ...d, items: d.items.map((it) => (it.type === 'place' ? { type: 'place' as const, place: hide(it.place) } : it)) }))
  }
}

/** The trip as a visitor of the customer's site receives it: hidden figures and hidden addresses removed. */
export const forVisitors = (trip: Trip): Trip => hideAddresses(hideStats(trip))
