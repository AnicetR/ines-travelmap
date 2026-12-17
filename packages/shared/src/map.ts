import type maplibregl from 'maplibre-gl'
import { LEG_MODES } from './schema'
import type { Trip } from './schema'
import { legStyles } from './style'

export const BASE_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron'
export const OPACITY_ALL = 0.9
export const OPACITY_DIM = 0.14

/** One LineString feature per leg, tagged with its day index and mode. */
export function legsGeoJSON(trip: Trip): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = []
  const seen = new Set<string>()
  trip.days.forEach((d, di) => {
    for (const it of d.items) {
      if (it.type !== 'leg' || seen.has(it.leg.id)) continue
      seen.add(it.leg.id)
      const coordinates = it.leg.path.coords.map((c) => [c[0], c[1]])
      if (coordinates.length < 2) continue
      features.push({ type: 'Feature', properties: { id: it.leg.id, mode: it.leg.mode, day: di }, geometry: { type: 'LineString', coordinates } })
    }
  })
  return { type: 'FeatureCollection', features }
}

export function opacityExpr(active: number | null, base = OPACITY_ALL): maplibregl.ExpressionSpecification | number {
  if (active === null) return base
  return ['case', ['==', ['get', 'day'], active], 1, OPACITY_DIM]
}

/** Adds the 'legs' source plus casing, one layer per mode, and an invisible wide hit layer. */
export function addLegLayers(map: maplibregl.Map, trip: Trip, sourceId = 'legs') {
  map.addSource(sourceId, { type: 'geojson', data: legsGeoJSON(trip) })
  map.addLayer({
    id: 'leg-casing', type: 'line', source: sourceId,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': '#ffffff', 'line-width': 7, 'line-opacity': 0.65 },
    filter: ['!', ['in', ['get', 'mode'], ['literal', ['hike', 'walk', 'ferry', 'cablecar', 'flight']]]]
  })
  for (const mode of LEG_MODES) {
    const s = legStyles[mode]
    map.addLayer({
      id: `leg-${mode}`, type: 'line', source: sourceId, filter: ['==', ['get', 'mode'], mode],
      layout: { 'line-cap': s.dash ? 'round' : 'butt', 'line-join': 'round' },
      paint: { 'line-color': s.color, 'line-width': s.width, 'line-opacity': OPACITY_ALL, ...(s.dash ? { 'line-dasharray': s.dash } : {}) }
    })
  }
  map.addLayer({ id: 'leg-hit', type: 'line', source: sourceId, paint: { 'line-width': 18, 'line-opacity': 0 } })
}

export function setLegData(map: maplibregl.Map, trip: Trip, sourceId = 'legs') {
  ;(map.getSource(sourceId) as maplibregl.GeoJSONSource | undefined)?.setData(legsGeoJSON(trip))
}

export function applyDayOpacity(map: maplibregl.Map, active: number | null) {
  for (const mode of LEG_MODES) if (map.getLayer(`leg-${mode}`)) map.setPaintProperty(`leg-${mode}`, 'line-opacity', opacityExpr(active))
  if (map.getLayer('leg-casing')) map.setPaintProperty('leg-casing', 'line-opacity', opacityExpr(active, 0.65))
}
