<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import maplibregl from 'maplibre-gl'
import {
  bbox, dayPoints, legStyles, LEG_MODES, modeEmoji, pathMidpoint, pinSvg,
  type Coord, type Leg, type LngLat, type Place, type Trip
} from '@tms/shared'
import { state, placeIndex } from '../state'

const props = defineProps<{ trip: Trip; styleUrl?: string }>()
const emit = defineEmits<{ selectPlace: [place: Place]; selectLeg: [leg: Leg]; blank: [] }>()

const el = ref<HTMLDivElement>()
let map: maplibregl.Map | undefined
let ready = false

interface PinRef { place: Place; days: Set<number>; label?: string; marker: maplibregl.Marker; node: HTMLDivElement }
const pins: PinRef[] = []
const iconMarkers: { marker: maplibregl.Marker; day: number; node: HTMLElement }[] = []

const OPACITY_ALL = 0.9
const OPACITY_DIM = 0.14

function buildData(trip: Trip) {
  const features: GeoJSON.Feature[] = []
  const seen = new Set<string>()
  trip.days.forEach((d, di) => {
    for (const it of d.items) {
      if (it.type !== 'leg' || seen.has(it.leg.id)) continue
      seen.add(it.leg.id)
      const coords = it.leg.path.coords.map((c) => [c[0], c[1]])
      if (coords.length < 2) continue
      features.push({
        type: 'Feature',
        properties: { id: it.leg.id, mode: it.leg.mode, day: di },
        geometry: { type: 'LineString', coordinates: coords }
      })
    }
  })
  return { type: 'FeatureCollection', features } as GeoJSON.FeatureCollection
}

function opacityExpr(active: number | null, base = OPACITY_ALL): maplibregl.ExpressionSpecification | number {
  if (active === null) return base
  return ['case', ['==', ['get', 'day'], active], 1, OPACITY_DIM]
}

function pinHtml(p: PinRef, active: number | null, selectedId?: string) {
  const dim = active !== null && !p.days.has(active)
  return pinSvg(p.place.kind, { label: p.label, dim, selected: p.place.id === selectedId })
}

function refreshPins() {
  const sel = state.selected?.type === 'place' ? state.selected.place.id : undefined
  for (const p of pins) {
    p.node.innerHTML = pinHtml(p, state.activeDay, sel)
    p.node.classList.toggle('sel', p.place.id === sel)
    p.marker.getElement().style.zIndex = p.place.id === sel ? '5' : p.place.kind === 'lodging' ? '3' : '2'
  }
  for (const m of iconMarkers) {
    m.node.style.opacity = state.activeDay === null || state.activeDay === m.day ? '1' : '0.2'
  }
}

function applyOpacity() {
  if (!map || !ready) return
  for (const mode of LEG_MODES) {
    if (map.getLayer(`leg-${mode}`)) map.setPaintProperty(`leg-${mode}`, 'line-opacity', opacityExpr(state.activeDay))
  }
  map.setPaintProperty('leg-casing', 'line-opacity', opacityExpr(state.activeDay, 0.65))
  refreshPins()
}

function fit(animate = true) {
  if (!map) return
  const pts: (LngLat | Coord)[] = state.activeDay === null
    ? props.trip.days.flatMap((d) => dayPoints(d))
    : dayPoints(props.trip.days[state.activeDay])
  const b = bbox(pts)
  if (!b) return
  const mobile = window.innerWidth < 900
  map.fitBounds([[b[0], b[1]], [b[2], b[3]]], {
    padding: mobile ? { top: 60, bottom: 50, left: 36, right: 36 } : { top: 90, bottom: 70, left: 70, right: 70 },
    duration: animate ? 900 : 0,
    maxZoom: 14
  })
}

function setup() {
  const trip = props.trip
  map = new maplibregl.Map({
    container: el.value!,
    style: props.styleUrl ?? 'https://tiles.openfreemap.org/styles/positron',
    attributionControl: false,
    center: [138.9, 35.35],
    zoom: 8,
    cooperativeGestures: false
  })
  const anyRouted = trip.days.some((d) => d.items.some((i) => i.type === 'leg' && i.leg.path.source === 'routed'))
  map.addControl(new maplibregl.AttributionControl({
    compact: true,
    customAttribution: ['<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a>'].concat(anyRouted ? ['Routes powered by <a href="https://www.geoapify.com/" target="_blank" rel="noopener">Geoapify</a>'] : [])
  }), 'bottom-right')
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')

  map.on('load', () => {
    const m = map!
    m.addSource('legs', { type: 'geojson', data: buildData(trip) })
    m.addLayer({
      id: 'leg-casing', type: 'line', source: 'legs',
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': 7, 'line-opacity': 0.65 },
      filter: ['!', ['in', ['get', 'mode'], ['literal', ['hike', 'walk', 'ferry', 'cablecar', 'flight']]]]
    })
    for (const mode of LEG_MODES) {
      const s = legStyles[mode]
      m.addLayer({
        id: `leg-${mode}`, type: 'line', source: 'legs',
        filter: ['==', ['get', 'mode'], mode],
        layout: { 'line-cap': s.dash ? 'round' : 'butt', 'line-join': 'round' },
        paint: {
          'line-color': s.color, 'line-width': s.width, 'line-opacity': OPACITY_ALL,
          ...(s.dash ? { 'line-dasharray': s.dash } : {})
        }
      })
    }
    m.addLayer({
      id: 'leg-hit', type: 'line', source: 'legs',
      paint: { 'line-width': 18, 'line-opacity': 0 }
    })
    m.on('mouseenter', 'leg-hit', () => (m.getCanvas().style.cursor = 'pointer'))
    m.on('mouseleave', 'leg-hit', () => (m.getCanvas().style.cursor = ''))
    m.on('click', 'leg-hit', (e) => {
      const id = e.features?.[0]?.properties?.id
      const leg = findLeg(id)
      if (leg) { e.originalEvent.stopPropagation(); emit('selectLeg', leg) }
    })
    m.on('click', (e) => {
      if (!(e as any).defaultPrevented && !e.originalEvent.cancelBubble) emit('blank')
    })

    // train/mode icons at leg midpoints for trains and ferries etc.
    trip.days.forEach((d, di) => {
      for (const it of d.items) {
        if (it.type !== 'leg') continue
        if (!['train', 'cablecar', 'ferry', 'flight'].includes(it.leg.mode)) continue
        const mid = pathMidpoint(it.leg.path.coords as Coord[])
        if (!mid) continue
        const node = document.createElement('button')
        node.className = 'mode-icon'
        node.textContent = modeEmoji[it.leg.mode]
        node.style.borderColor = legStyles[it.leg.mode].color
        node.addEventListener('click', (ev) => { ev.stopPropagation(); emit('selectLeg', it.leg) })
        const marker = new maplibregl.Marker({ element: node }).setLngLat(mid).addTo(m)
        iconMarkers.push({ marker, day: di, node })
      }
    })

    ready = true
    fit(false)
    applyOpacity()
  })

  // pins: dedupe places across days
  const idx = new Map<string, PinRef>()
  trip.days.forEach((d, di) => {
    for (const it of d.items) {
      if (it.type !== 'place') continue
      const found = idx.get(it.place.id)
      if (found) { found.days.add(di); continue }
      const node = document.createElement('div')
      node.className = 'pin'
      node.title = it.place.name
      const holder = document.createElement('button')
      holder.className = 'pin-btn'
      holder.setAttribute('aria-label', it.place.name)
      holder.appendChild(node)
      const ref: PinRef = {
        place: it.place, days: new Set([di]), node,
        label: it.place.kind === 'lodging' ? String(di + 1) : undefined,
        marker: new maplibregl.Marker({ element: holder, anchor: 'bottom' }).setLngLat(it.place.coord).addTo(map!)
      }
      holder.addEventListener('click', (ev) => { ev.stopPropagation(); emit('selectPlace', it.place) })
      idx.set(it.place.id, ref)
      pins.push(ref)
    }
  })
  refreshPins()
}

function findLeg(id: string): Leg | undefined {
  for (const d of props.trip.days) for (const it of d.items) if (it.type === 'leg' && it.leg.id === id) return it.leg
}

onMounted(setup)
onBeforeUnmount(() => map?.remove())

watch(() => state.activeDay, () => { applyOpacity(); if (ready) fit() })
watch(() => state.selected, () => refreshPins())

defineExpose({
  flyToPlace(p: Place) { map?.easeTo({ center: p.coord, zoom: Math.max(map.getZoom(), 13), duration: 700 }) },
  flyToLeg(l: Leg) {
    const b = bbox(l.path.coords as Coord[])
    if (b && map) map.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 100, duration: 700, maxZoom: 15 })
  },
  resize() { map?.resize() }
})
void placeIndex
</script>

<template>
  <div ref="el" class="map"></div>
</template>
