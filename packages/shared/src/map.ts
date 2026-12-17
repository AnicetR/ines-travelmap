import type maplibregl from 'maplibre-gl'
import { LEG_MODES } from './schema'
import type { Trip } from './schema'
import { legStyles } from './style'

export const BASE_STYLE_URL = 'https://tiles.openfreemap.org/styles/positron'
/** Calm, warm basemap palette: cream land, sage green, misty blue water, soft peach roads. */
export const chillPalette = {
  land: '#f6f1e7',
  residential: '#f1ebdf',
  park: '#dfe8d3',
  wood: '#d3e1c6',
  water: '#c3dbe3',
  waterway: '#b3d1dc',
  building: '#ebe3d5',
  buildingOutline: '#e0d6c4',
  roadMinor: '#fbf8f1',
  roadMajor: '#fffdf8',
  roadCasing: '#e7dcc8',
  motorway: '#f8dcc0',
  motorwayCasing: '#ecc9a6',
  path: '#e4d8c3',
  rail: '#d9cfbd',
  boundary: '#c9b8a8',
  label: '#6b6459',
  labelStrong: '#4d463d',
  labelWater: '#5f8796',
  halo: 'rgba(250,246,238,0.85)'
} as const

/**
 * Repaints the OpenFreeMap Positron style with the chill palette.
 * Layers that are missing (custom style) are skipped, so it is safe on any style.
 */
export function applyChillBasemap(map: maplibregl.Map) {
  const p = chillPalette
  const paint = (id: string, prop: string, value: unknown) => {
    if (map.getLayer(id)) map.setPaintProperty(id, prop, value as never)
  }
  paint('background', 'background-color', p.land)
  paint('park', 'fill-color', p.park)
  paint('landcover_wood', 'fill-color', p.wood)
  paint('landuse_residential', 'fill-color', p.residential)
  paint('water', 'fill-color', p.water)
  paint('waterway', 'line-color', p.waterway)
  paint('building', 'fill-color', p.building)
  paint('building', 'fill-outline-color', p.buildingOutline)
  for (const id of ['highway_path']) paint(id, 'line-color', p.path)
  paint('highway_minor', 'line-color', p.roadMinor)
  paint('highway_major_inner', 'line-color', p.roadMajor)
  paint('highway_major_subtle', 'line-color', p.roadMinor)
  for (const id of ['highway_major_casing', 'tunnel_motorway_casing']) paint(id, 'line-color', p.roadCasing)
  for (const id of ['highway_motorway_inner', 'highway_motorway_bridge_inner', 'tunnel_motorway_inner']) paint(id, 'line-color', p.motorway)
  for (const id of ['highway_motorway_subtle']) paint(id, 'line-color', p.motorway)
  for (const id of ['highway_motorway_casing', 'highway_motorway_bridge_casing']) paint(id, 'line-color', p.motorwayCasing)
  for (const id of ['railway', 'railway_service', 'railway_transit']) paint(id, 'line-color', p.rail)
  for (const id of ['railway_dashline', 'railway_service_dashline', 'railway_transit_dashline']) paint(id, 'line-color', p.land)
  for (const id of ['boundary_2', 'boundary_3', 'boundary_disputed']) paint(id, 'line-color', p.boundary)
  for (const id of ['water_name_point_label', 'water_name_line_label', 'waterway_line_label']) {
    paint(id, 'text-color', p.labelWater)
    paint(id, 'text-halo-color', p.halo)
  }
  for (const id of ['highway-name-path', 'highway-name-minor', 'highway-name-major', 'airport']) {
    paint(id, 'text-color', p.label)
    paint(id, 'text-halo-color', p.halo)
  }
  for (const id of ['label_other', 'label_village', 'label_town', 'label_state', 'label_city', 'label_city_capital', 'label_country_3', 'label_country_2', 'label_country_1']) {
    paint(id, 'text-color', p.labelStrong)
    paint(id, 'text-halo-color', p.halo)
  }
}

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
    paint: { 'line-color': '#fffaf0', 'line-width': 7, 'line-opacity': 0.7 },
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
