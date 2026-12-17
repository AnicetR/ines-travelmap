<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import maplibregl from 'maplibre-gl'
import {
  BASE_STYLE_URL, applyChillBasemap, isLodging, markerSvg, addLegLayers, applyDayOpacity, bbox, dayPoints, kindColors, pathMidpoint, pinSvg, setLegData,
  type Coord, type LngLat, type Place
} from '@tms/shared'
import { useStudio } from '../store'
import { useUi } from '../ui'

const s = useStudio()
const ui = useUi()
const el = ref<HTMLDivElement>()
let map: maplibregl.Map | undefined
let ready = false

const pins = new Map<string, { marker: maplibregl.Marker; node: HTMLDivElement }>()
let handles: maplibregl.Marker[] = []
const menu = ref<{ x: number; y: number; coord: LngLat } | null>(null)

const activeIndex = () => {
  const i = s.trip!.days.findIndex((d) => d.id === s.activeDayId)
  return i < 0 ? null : i
}

// ---------- pins ----------
function syncPins() {
  if (!map || !s.trip) return
  const first = new Map<string, number>() // place id → first day index
  s.trip.days.forEach((d, di) => d.items.forEach((it) => { if (it.type === 'place' && !first.has(it.place.id)) first.set(it.place.id, di) }))
  const seen = new Set<string>()
  const act = activeIndex()
  for (const [id, di] of first) {
    const p = s.placeMap.get(id)!
    seen.add(id)
    const inActive = act === null || s.trip.days[act].items.some((it) => it.type === 'place' && it.place.id === id)
    const selected = s.selection.kind === 'place' && s.selection.id === id
    const html = p.independent
      ? markerSvg(p.kind, { dim: !inActive, selected })
      : pinSvg(p.kind, { label: isLodging(p.kind) ? String(di + 1) : undefined, dim: !inActive, selected })
    let rec = pins.get(id)
    // a place turned into a marker (or back) needs its other shape
    if (rec && rec.marker.getElement().classList.contains('marker') !== !!p.independent) { rec.marker.remove(); pins.delete(id); rec = undefined }
    if (!rec) {
      const node = document.createElement('div')
      node.className = 'pin'
      const btn = document.createElement('button')
      btn.className = p.independent ? 'pin-btn marker' : 'pin-btn'
      btn.appendChild(node)
      btn.addEventListener('click', (e) => { e.stopPropagation(); s.selection = { kind: 'place', id }; const d = s.trip!.days.find((x) => x.items.some((i) => i.type === 'place' && i.place.id === id)); if (d) s.activeDayId = d.id })
      const marker = new maplibregl.Marker({ element: btn, anchor: p.independent ? 'center' : 'bottom', draggable: true }).setLngLat(p.coord).addTo(map)
      marker.on('dragend', () => { const ll = marker.getLngLat(); s.movePlaceCoord(id, [ll.lng, ll.lat]) })
      rec = { marker, node }
      pins.set(id, rec)
    }
    rec.node.innerHTML = html
    rec.node.title = p.name
    rec.marker.setLngLat(p.coord)
    rec.marker.getElement().style.zIndex = s.selection.kind === 'place' && s.selection.id === id ? '5' : '2'
  }
  for (const [id, rec] of pins) if (!seen.has(id)) { rec.marker.remove(); pins.delete(id) }
}

// ---------- route handles for the selected leg ----------
function clearHandles() { handles.forEach((h) => h.remove()); handles = [] }

function insertVia(legId: string, q: LngLat) {
  const leg = s.findLeg(legId)!
  const from = s.placeMap.get(leg.fromPlaceId)!, to = s.placeMap.get(leg.toPlaceId)!
  const pts = [from.coord, ...leg.via, to.coord]
  let best = 0, bd = Infinity
  for (let i = 0; i < pts.length - 1; i++) {
    const d = segDist(q, pts[i], pts[i + 1])
    if (d < bd) { bd = d; best = i }
  }
  leg.via.splice(best, 0, q)
  s.rerouteSoon(legId)
}
function segDist(p: LngLat, a: LngLat, b: LngLat) {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const l = dx * dx + dy * dy
  const t = l === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l))
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))
}

function syncHandles() {
  clearHandles()
  const leg = s.selectedLeg
  if (!map || !leg || ui.drawing) return
  leg.via.forEach((v, i) => {
    const n = document.createElement('div')
    n.className = 'via'
    n.title = 'Drag to reshape · right-click to remove'
    n.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); leg.via.splice(i, 1); s.rerouteSoon(leg.id) })
    const m = new maplibregl.Marker({ element: n, draggable: true }).setLngLat(v).addTo(map!)
    m.on('dragend', () => { const ll = m.getLngLat(); leg.via[i] = [ll.lng, ll.lat]; s.rerouteSoon(leg.id) })
    handles.push(m)
  })
  const mid = pathMidpoint(leg.path.coords as Coord[])
  if (mid) {
    const n = document.createElement('div')
    n.className = 'via ghost'
    n.title = 'Drag to add a via point'
    const m = new maplibregl.Marker({ element: n, draggable: true }).setLngLat(mid).addTo(map)
    m.on('dragend', () => { const ll = m.getLngLat(); insertVia(leg.id, [ll.lng, ll.lat]) })
    handles.push(m)
  }
}

// ---------- nearby results ----------
function syncNearby() {
  if (!map || !ready) return
  const src = map.getSource('nearby') as maplibregl.GeoJSONSource
  src.setData({
    type: 'FeatureCollection',
    features: ui.nearbyResults.map((n) => ({
      type: 'Feature', properties: { ref: n.osmRef, name: n.name, color: kindColors[n.kind as keyof typeof kindColors] ?? '#6d6a64', sel: n.osmRef === ui.nearbySelected ? 1 : 0 },
      geometry: { type: 'Point', coordinates: n.coord }
    }))
  })
}

function fit() {
  if (!map || !s.trip) return
  const pts = s.trip.days.flatMap((d) => dayPoints(d))
  const b = bbox(pts)
  if (b) map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 80, duration: 0, maxZoom: 13 })
}

function setup() {
  map = new maplibregl.Map({ container: el.value!, style: BASE_STYLE_URL, center: [138.9, 35.4], zoom: 6, doubleClickZoom: false })
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left')
  map.on('load', () => {
    const m = map!
    applyChillBasemap(m)
    addLegLayers(m, s.trip!)
    m.addSource('nearby', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    m.addLayer({
      id: 'nearby', type: 'circle', source: 'nearby',
      paint: { 'circle-radius': ['case', ['==', ['get', 'sel'], 1], 10, 7], 'circle-color': ['get', 'color'], 'circle-opacity': 0.55, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 }
    })
    m.on('mouseenter', 'nearby', () => (m.getCanvas().style.cursor = 'pointer'))
    m.on('mouseleave', 'nearby', () => (m.getCanvas().style.cursor = ''))
    m.on('click', 'nearby', (e) => { const r = e.features?.[0]?.properties?.ref; if (r) { ui.nearbySelected = r; ui.leftTab = 'nearby' } })
    m.on('mouseenter', 'leg-hit', () => (m.getCanvas().style.cursor = 'pointer'))
    m.on('mouseleave', 'leg-hit', () => (m.getCanvas().style.cursor = ''))
    m.on('click', 'leg-hit', (e) => {
      if (ui.drawing) return
      const id = e.features?.[0]?.properties?.id
      if (id) { s.selection = { kind: 'leg', id }; const d = s.dayOfLeg(id); if (d) s.activeDayId = d.id }
    })
    m.on('dblclick', 'leg-hit', (e) => {
      const id = e.features?.[0]?.properties?.id
      if (id && s.selection.kind === 'leg' && s.selection.id === id) { e.preventDefault(); insertVia(id, [e.lngLat.lng, e.lngLat.lat]) }
    })
    ready = true
    fit()
    refreshAll()
  })
  map.on('moveend', () => { const c = map!.getCenter(); ui.mapCenter = [c.lng, c.lat] })
  map.on('click', (e) => {
    menu.value = null
    if (ui.drawing && s.selectedLeg) {
      const leg = s.selectedLeg
      const cs = leg.path.source === 'drawn' ? [...leg.path.coords] : []
      cs.push([e.lngLat.lng, e.lngLat.lat] as Coord)
      s.setDrawn(leg.id, cs)
    }
  })
  map.on('contextmenu', (e) => {
    const r = el.value!.getBoundingClientRect()
    menu.value = { x: e.originalEvent.clientX - r.left, y: e.originalEvent.clientY - r.top, coord: [e.lngLat.lng, e.lngLat.lat] }
  })
}

function refreshAll() {
  if (!map || !ready || !s.trip) return
  setLegData(map, s.trip)
  applyDayOpacity(map, activeIndex())
  syncPins()
  syncNearby()
}

onMounted(setup)
onBeforeUnmount(() => { clearHandles(); map?.remove() })

watch(() => s.trip, refreshAll, { deep: true })
watch(() => s.activeDayId, () => { refreshAll(); const d = s.activeDay; if (d && map) { const b = bbox(dayPoints(d)); if (b && d.items.length > 1) map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 90, duration: 600, maxZoom: 14 }) } })
watch(() => s.selection, () => { syncPins(); syncHandles() })
watch(() => s.selectedLeg?.via.length, syncHandles)
watch(() => s.selectedLeg?.path.coords, () => { if (!ui.drawing) syncHandles() })
watch(() => ui.drawing, syncHandles)
watch(() => [ui.nearbyResults, ui.nearbySelected], syncNearby)
watch(() => ui.flyTarget, (t) => { if (t && map) map.easeTo({ center: t.coord, zoom: t.zoom ?? Math.max(map.getZoom(), 13), duration: 600 }) })
watch(() => s.selection, (sel) => {
  if (sel.kind === 'leg' && map) {
    const l = s.findLeg(sel.id)
    const b = l && bbox(l.path.coords)
    if (b) map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: { top: 80, bottom: 80, left: 80, right: 80 }, duration: 600, maxZoom: 15 })
  }
  if (sel.kind === 'place') { const p = s.placeMap.get(sel.id); if (p && map && !map.getBounds().contains(p.coord)) map.easeTo({ center: p.coord, duration: 500 }) }
})

function addHere() {
  const m = menu.value!
  menu.value = null
  if (!s.trip!.days.length) s.addDay()
  const p: Place = s.newPlace('custom', 'New place', m.coord)
  s.addPlaceToDay(s.activeDayId ?? s.trip!.days[0].id, p)
}
function markerHere() {
  const m = menu.value!
  menu.value = null
  if (!s.trip!.days.length) s.addDay()
  s.addMarkerToDay(s.activeDayId ?? s.trip!.days[0].id, s.newPlace('viewpoint', 'New marker', m.coord))
}
function nearbyHere() {
  const m = menu.value!
  menu.value = null
  ui.nearbyCenter = m.coord
  ui.leftTab = 'nearby'
}
</script>

<template>
  <div class="map-pane">
    <div ref="el" class="emap"></div>
    <ul v-if="menu" class="ctx" :style="{ left: menu.x + 'px', top: menu.y + 'px' }">
      <li><button @click="addHere">Add place here</button></li>
      <li><button @click="markerHere">Add independent marker here</button></li>
      <li><button @click="nearbyHere">Nearby here…</button></li>
    </ul>
    <p v-if="ui.drawing" class="draw-hint">Click the map to draw the route by hand. <button class="btn small" @click="ui.drawing = false">Done</button></p>
  </div>
</template>
