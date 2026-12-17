import { reactive } from 'vue'
import type { Leg, Place, Trip } from '@tms/shared'

export type Selection =
  | { type: 'place'; place: Place }
  | { type: 'leg'; leg: Leg; from?: Place; to?: Place }
  | null

export const state = reactive({
  trip: null as Trip | null,
  /** index of the active day, null = whole trip */
  activeDay: null as number | null,
  selected: null as Selection
})

export const photoUrl = (id: string) => `photos/${id}.webp`

export function placeIndex(trip: Trip): Map<string, Place> {
  const m = new Map<string, Place>()
  for (const d of trip.days) for (const it of d.items) if (it.type === 'place' && !m.has(it.place.id)) m.set(it.place.id, it.place)
  return m
}
