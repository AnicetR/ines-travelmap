import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { nanoid } from 'nanoid'
import {
  TripSchema, legInputHash, googleMapsUrl, pathDistance,
  type Day, type Leg, type LegMode, type LngLat, type Place, type PlaceKind, type Trip, type Coord
} from '@tms/shared'
import { api, json } from './api'

export type Selection =
  | { kind: 'trip' }
  | { kind: 'day'; id: string }
  | { kind: 'place'; id: string }
  | { kind: 'leg'; id: string }

export type ApiResult<T> = T extends Promise<infer R> ? R : T

export const useStudio = defineStore('studio', () => {
  const trips = ref<Awaited<ReturnType<typeof listTrips>>>([])
  const trip = ref<Trip | null>(null)
  const selection = ref<Selection>({ kind: 'trip' })
  const activeDayId = ref<string | null>(null)
  const saveState = ref<'saved' | 'saving' | 'error'>('saved')
  const toast = ref<{ text: string; kind: 'info' | 'warn' } | null>(null)
  const newLegMode = ref<LegMode>('car')
  const autoConnect = ref(true)
  const routing = ref(0)

  // ---- undo / redo (snapshots after each pause in editing) ----
  const past: string[] = []
  const future: string[] = []
  let lastSnapshot = ''
  let skipHistory = false
  const canUndo = ref(false)
  const canRedo = ref(false)
  const syncFlags = () => { canUndo.value = past.length > 0; canRedo.value = future.length > 0 }

  async function listTrips() {
    return json<{ id: string; slug: string; title: string; updatedAt: string; heroPhotoId?: string; dayCount: number; placeCount: number }[]>(await api.api.trips.$get())
  }
  async function refreshTrips() { trips.value = await listTrips() }

  async function createTrip(title: string) {
    const t = await json<Trip>(await api.api.trips.$post({ json: { title } }))
    await refreshTrips()
    return t.id
  }
  async function duplicateTrip(id: string) {
    await api.api.trips[':id'].duplicate.$post({ param: { id } })
    await refreshTrips()
  }
  async function deleteTrip(id: string) {
    await api.api.trips[':id'].$delete({ param: { id } })
    await refreshTrips()
  }

  async function openTrip(id: string) {
    const t = TripSchema.parse(await json(await api.api.trips[':id'].$get({ param: { id } })))
    skipHistory = true
    trip.value = t
    lastSnapshot = JSON.stringify(t)
    past.length = 0; future.length = 0; syncFlags()
    selection.value = { kind: 'trip' }
    activeDayId.value = t.days[0]?.id ?? null
    saveState.value = 'saved'
    serverStamp = t.updatedAt
    startWatching(id)
    queueMicrotask(() => { skipHistory = false })
  }
  function closeTrip() { flushSave(); stopWatching(); trip.value = null; refreshTrips() }

  // ---- changes made outside the editor (MCP tools) ----
  let serverStamp = ''
  let poller: ReturnType<typeof setInterval> | undefined
  function stopWatching() { clearInterval(poller); poller = undefined }
  function startWatching(id: string) {
    stopWatching()
    poller = setInterval(async () => {
      if (!trip.value || trip.value.id !== id || saveState.value !== 'saved') return
      try {
        const row = (await listTrips()).find((t) => t.id === id)
        if (row && row.updatedAt !== serverStamp && saveState.value === 'saved') await reloadFromServer('Trip updated from outside the editor.')
      } catch { /* server briefly unavailable */ }
    }, 2000)
  }
  async function reloadFromServer(message: string) {
    if (!trip.value) return
    const sel = selection.value, day = activeDayId.value
    const t = TripSchema.parse(await json(await api.api.trips[':id'].$get({ param: { id: trip.value.id } })))
    skipHistory = true
    trip.value = t
    lastSnapshot = JSON.stringify(t)
    serverStamp = t.updatedAt
    activeDayId.value = t.days.some((d) => d.id === day) ? day : t.days[0]?.id ?? null
    const exists = sel.kind === 'trip' || (sel.kind === 'day' && t.days.some((d) => d.id === sel.id)) ||
      (sel.kind === 'place' && placeMap.value.has(sel.id)) || (sel.kind === 'leg' && !!findLeg(sel.id))
    if (!exists) selection.value = { kind: 'trip' }
    saveState.value = 'saved'
    say(message)
    queueMicrotask(() => { skipHistory = false })
  }

  // ---- autosave + history ----
  let timer: ReturnType<typeof setTimeout> | undefined
  async function flushSave() {
    clearTimeout(timer)
    if (!trip.value) return
    saveState.value = 'saving'
    try {
      const r = await api.api.trips[':id'].$put({ param: { id: trip.value.id }, json: trip.value }, { headers: { 'x-base-updated-at': serverStamp } })
      if (r.status === 409) { await reloadFromServer('Trip was changed elsewhere, so your last edit was not saved. Reloaded the latest version.'); return }
      if (!r.ok) throw new Error('save failed')
      serverStamp = ((await r.json()) as { updatedAt: string }).updatedAt
      saveState.value = 'saved'
    } catch { saveState.value = 'error' }
  }
  watch(trip, (t) => {
    if (!t) return
    clearTimeout(timer)
    saveState.value = 'saving'
    timer = setTimeout(() => {
      const snap = JSON.stringify(t)
      if (snap !== lastSnapshot) {
        if (!skipHistory) { past.push(lastSnapshot); if (past.length > 100) past.shift(); future.length = 0; syncFlags() }
        lastSnapshot = snap
      }
      skipHistory = false
      flushSave()
    }, 600)
  }, { deep: true })

  function restore(snap: string) {
    skipHistory = true
    trip.value = TripSchema.parse(JSON.parse(snap))
    lastSnapshot = snap
  }
  function undo() {
    if (!trip.value) return
    const cur = JSON.stringify(trip.value)
    if (cur !== lastSnapshot) { // unsaved edit in flight: revert to last snapshot
      restore(lastSnapshot); return
    }
    const prev = past.pop()
    if (prev === undefined) return
    future.push(cur); restore(prev); syncFlags()
  }
  function redo() {
    const next = future.pop()
    if (next === undefined || !trip.value) return
    past.push(JSON.stringify(trip.value)); restore(next); syncFlags()
  }

  // ---- lookups ----
  const placeMap = computed(() => {
    const m = new Map<string, Place>()
    for (const d of trip.value?.days ?? []) for (const it of d.items) if (it.type === 'place' && !m.has(it.place.id)) m.set(it.place.id, it.place)
    return m
  })
  const activeDay = computed(() => trip.value?.days.find((d) => d.id === activeDayId.value) ?? null)
  const selectedPlace = computed(() => (selection.value.kind === 'place' ? placeMap.value.get(selection.value.id) ?? null : null))
  const selectedLeg = computed<Leg | null>(() => {
    if (selection.value.kind !== 'leg') return null
    for (const d of trip.value?.days ?? []) for (const it of d.items) if (it.type === 'leg' && it.leg.id === (selection.value as { id: string }).id) return it.leg
    return null
  })
  function dayOfLeg(legId: string): Day | undefined {
    return trip.value?.days.find((d) => d.items.some((i) => i.type === 'leg' && i.leg.id === legId))
  }

  function say(text: string, kind: 'info' | 'warn' = 'info') {
    toast.value = { text, kind }
    setTimeout(() => { if (toast.value?.text === text) toast.value = null }, kind === 'warn' ? 7000 : 3000)
  }

  // ---- days ----
  function addDay() {
    const t = trip.value!
    const d: Day = { id: nanoid(10), title: `DAY ${t.days.length + 1}`, summary: '', items: [] }
    t.days.push(d)
    activeDayId.value = d.id
    selection.value = { kind: 'day', id: d.id }
  }
  function removeDay(id: string) {
    const t = trip.value!
    t.days = t.days.filter((d) => d.id !== id)
    if (activeDayId.value === id) activeDayId.value = t.days[0]?.id ?? null
    selection.value = { kind: 'trip' }
  }
  function moveDay(id: string, dir: -1 | 1) {
    const t = trip.value!
    const i = t.days.findIndex((d) => d.id === id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= t.days.length) return
    ;[t.days[i], t.days[j]] = [t.days[j], t.days[i]]
  }

  // ---- places ----
  function newPlace(kind: PlaceKind, name: string, coord: LngLat, extra: Partial<Place> = {}): Place {
    return { id: nanoid(10), kind, name, coord, photoIds: [], googleMapsUrl: googleMapsUrl(name), ...extra }
  }

  /** Adds a place at the end of a day; auto-connects it with a routed leg from the previous place. */
  async function addPlaceToDay(dayId: string, place: Place) {
    const d = trip.value!.days.find((x) => x.id === dayId)
    if (!d) return
    // markers sit beside the route, so the stop to connect from is the last item that is not a marker
    const last = [...d.items].reverse().find((it) => it.type !== 'place' || !it.place.independent)
    d.items.push({ type: 'place', place })
    selection.value = { kind: 'place', id: place.id }
    if (autoConnect.value && !place.independent && last?.type === 'place' && last.place.id !== place.id) {
      await addLeg(dayId, last.place.id, place.id, newLegMode.value)
    }
  }

  /**
   * Adds an independent marker: a point of interest with its own photo and description that no leg touches.
   * It goes right after the selected item of that day (so A1, A2, A3 follow A in order), or at the end.
   */
  function addMarkerToDay(dayId: string, marker: Place) {
    const d = trip.value!.days.find((x) => x.id === dayId)
    if (!d) return
    marker.independent = true
    if (marker.googleMapsUrl === googleMapsUrl(marker.name)) marker.googleMapsUrl = undefined // opens at the GPS coordinates instead
    const sel = selection.value
    const at = sel.kind === 'place' || sel.kind === 'leg'
      ? d.items.findIndex((it) => (it.type === 'place' ? sel.kind === 'place' && it.place.id === sel.id : sel.kind === 'leg' && it.leg.id === sel.id))
      : -1
    d.items.splice(at >= 0 ? at + 1 : d.items.length, 0, { type: 'place', place: marker })
    selection.value = { kind: 'place', id: marker.id }
  }
  /** A place that a leg starts or ends at cannot be an independent marker. */
  function hasLeg(placeId: string): boolean {
    return (trip.value?.days ?? []).some((d) => d.items.some((it) => it.type === 'leg' && (it.leg.fromPlaceId === placeId || it.leg.toPlaceId === placeId)))
  }
  function setIndependent(id: string, on: boolean) {
    if (on && hasLeg(id)) { say('A leg starts or ends here, so it cannot be a marker. Remove the leg first.', 'warn'); return }
    const p = placeMap.value.get(id)
    updatePlace(id, { independent: on || undefined, ...(on && p?.googleMapsUrl === googleMapsUrl(p.name) ? { googleMapsUrl: undefined } : {}) })
  }
  function updatePlace(id: string, patch: Partial<Place>) {
    for (const d of trip.value!.days) for (const it of d.items) if (it.type === 'place' && it.place.id === id) Object.assign(it.place, patch)
  }
  function removePlace(id: string) {
    for (const d of trip.value!.days) {
      d.items = d.items.filter((it) => (it.type === 'place' ? it.place.id !== id : it.leg.fromPlaceId !== id && it.leg.toPlaceId !== id))
    }
    selection.value = { kind: 'trip' }
  }
  function removeItem(dayId: string, itemId: string) {
    const d = trip.value!.days.find((x) => x.id === dayId)!
    d.items = d.items.filter((it) => (it.type === 'place' ? it.place.id !== itemId : it.leg.id !== itemId))
    // a place removed from a day also drops that day's legs touching it
    d.items = d.items.filter((it) => it.type !== 'leg' || (it.leg.fromPlaceId !== itemId && it.leg.toPlaceId !== itemId))
    selection.value = { kind: 'day', id: dayId }
  }
  function movePlaceCoord(id: string, coord: LngLat) {
    updatePlace(id, { coord })
    for (const d of trip.value!.days) for (const it of d.items) {
      if (it.type === 'leg' && (it.leg.fromPlaceId === id || it.leg.toPlaceId === id)) void rerouteLeg(it.leg.id)
    }
  }

  // ---- legs ----
  async function addLeg(dayId: string, fromId: string, toId: string, mode: LegMode) {
    const d = trip.value!.days.find((x) => x.id === dayId)
    const from = placeMap.value.get(fromId), to = placeMap.value.get(toId)
    if (!d || !from || !to || from.independent || to.independent) return
    const leg: Leg = {
      id: nanoid(10), mode, fromPlaceId: fromId, toPlaceId: toId, via: [],
      path: { source: 'straight', coords: [from.coord, to.coord], inputHash: '' }, distanceM: pathDistance([from.coord, to.coord] as Coord[])
    }
    // insert right after the 'from' place if it is directly followed by 'to'; otherwise at the end
    const fi = d.items.findIndex((it) => it.type === 'place' && it.place.id === fromId)
    const ti = d.items.findIndex((it) => it.type === 'place' && it.place.id === toId)
    if (fi >= 0 && ti === fi + 1) d.items.splice(ti, 0, { type: 'leg', leg })
    else d.items.push({ type: 'leg', leg })
    await rerouteLeg(leg.id)
  }

  function findLeg(id: string): Leg | undefined {
    for (const d of trip.value?.days ?? []) for (const it of d.items) if (it.type === 'leg' && it.leg.id === id) return it.leg
  }

  /** Re-routes a leg through its from, via points, to. */
  async function rerouteLeg(id: string, force = true) {
    const leg = findLeg(id)
    if (!leg) return
    const from = placeMap.value.get(leg.fromPlaceId), to = placeMap.value.get(leg.toPlaceId)
    if (!from || !to) return
    const hash = legInputHash(leg, from.coord, to.coord)
    if (!force && leg.path.inputHash === hash && leg.path.source !== 'straight') return
    const points = [from.coord, ...leg.via, to.coord]
    routing.value++
    try {
      const r = await json<{
        source: 'routed' | 'straight'; provider?: string; coords: Coord[]; distanceM: number; durationS?: number; ascentM?: number; descentM?: number; warning?: string
      }>(await api.api.route.$post({ json: { mode: leg.mode, points } }))
      const l = findLeg(id)
      if (!l) return
      l.path = { source: r.source, provider: r.provider, coords: r.coords as Coord[], inputHash: hash }
      l.distanceM = r.distanceM
      l.durationS = r.durationS
      l.ascentM = r.ascentM
      l.descentM = r.descentM
      if (r.warning) say(r.warning, 'warn')
    } catch (e) {
      say(`Routing failed: ${(e as Error).message}`, 'warn')
    } finally { routing.value-- }
  }

  const reroutes = new Map<string, ReturnType<typeof setTimeout>>()
  /** Debounced re-route used while dragging via points (~300 ms). */
  function rerouteSoon(id: string) {
    clearTimeout(reroutes.get(id))
    reroutes.set(id, setTimeout(() => rerouteLeg(id), 300))
  }

  function setLegMode(id: string, mode: LegMode) {
    const l = findLeg(id)
    if (!l) return
    l.mode = mode
    // Geometry that came from a file or was drawn by hand is the user's; only router/straight paths are recomputed.
    if (['imported', 'gpx', 'drawn'].includes(l.path.source)) {
      if (mode !== 'hike' && mode !== 'walk') { l.ascentM = undefined; l.descentM = undefined; l.durationS = undefined }
      return
    }
    void rerouteLeg(id)
  }

  const BY_DESIGN_STRAIGHT: LegMode[] = ['ferry', 'cablecar', 'flight']
  /** Routes every leg that is still a straight line (all days, or one day), one after another through the server's throttle. */
  async function routeUnrouted(dayId?: string) {
    const legs = (trip.value?.days ?? []).filter((d) => !dayId || d.id === dayId)
      .flatMap((d) => d.items.flatMap((it) => (it.type === 'leg' ? [it.leg] : [])))
      .filter((l) => l.path.source === 'straight' && !BY_DESIGN_STRAIGHT.includes(l.mode))
    if (!legs.length) { say('No straight legs to route.'); return }
    for (let i = 0; i < legs.length; i++) {
      say(`Routing ${i + 1}/${legs.length}…`)
      await rerouteLeg(legs[i].id)
    }
    say(`Routed ${legs.length} leg${legs.length > 1 ? 's' : ''}.`)
  }

  function setDrawn(id: string, coords: Coord[]) {
    const l = findLeg(id)
    if (!l) return
    l.path = { source: 'drawn', coords, inputHash: '' }
    l.distanceM = pathDistance(coords)
  }

  async function importGpx(legId: string | null, dayId: string, xml: string, name: string) {
    const g = await json<{ coords: Coord[]; distanceM: number; ascentM: number; descentM: number; durationS: number }>(
      await api.api.gpx.$post({ json: { xml } }))
    let leg = legId ? findLeg(legId) : undefined
    if (!leg) {
      const start = g.coords[0], end = g.coords[g.coords.length - 1]
      const a = newPlace('checkpoint', 'Trail start', [start[0], start[1]])
      const b = newPlace('checkpoint', 'Trail end', [end[0], end[1]])
      await addPlaceToDay(dayId, a)
      const d = trip.value!.days.find((x) => x.id === dayId)!
      d.items.push({ type: 'place', place: b })
      leg = {
        id: nanoid(10), mode: 'hike', fromPlaceId: a.id, toPlaceId: b.id, via: [], label: name.replace(/\.gpx$/i, ''),
        path: { source: 'gpx', coords: g.coords, inputHash: '' }, distanceM: g.distanceM
      }
      d.items.splice(d.items.length - 1, 0, { type: 'leg', leg })
      leg = findLeg(leg.id)!
    }
    leg.path = { source: 'gpx', coords: g.coords, inputHash: '' }
    leg.distanceM = g.distanceM
    leg.ascentM = g.ascentM
    leg.descentM = g.descentM
    leg.durationS = g.durationS
    selection.value = { kind: 'leg', id: leg.id }
  }

  return {
    trips, trip, selection, activeDayId, activeDay, saveState, toast, newLegMode, autoConnect, routing,
    canUndo, canRedo, placeMap, selectedPlace, selectedLeg,
    refreshTrips, createTrip, duplicateTrip, deleteTrip, openTrip, closeTrip, flushSave, undo, redo, say,
    addDay, removeDay, moveDay, newPlace, addPlaceToDay, addMarkerToDay, setIndependent, hasLeg, updatePlace, removePlace, removeItem, movePlaceCoord,
    addLeg, rerouteLeg, routeUnrouted, rerouteSoon, setLegMode, setDrawn, importGpx, findLeg, dayOfLeg
  }
})
