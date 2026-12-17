import { haversine, type LngLat, type PlaceKind } from '@tms/shared'
import { overpass } from './overpass'

export const NEARBY_CATEGORIES = {
  lodging: { label: 'Lodging', kind: 'lodging' as PlaceKind, filters: ['["tourism"~"^(hotel|guest_house|hostel|motel|alpine_hut)$"]'] },
  food: { label: 'Restaurants & cafés', kind: 'restaurant' as PlaceKind, filters: ['["amenity"~"^(restaurant|cafe)$"]'] },
  viewpoint: { label: 'Viewpoints', kind: 'viewpoint' as PlaceKind, filters: ['["tourism"="viewpoint"]'] },
  onsen: { label: 'Onsen', kind: 'onsen' as PlaceKind, filters: ['["amenity"="public_bath"]', '["bath:type"="onsen"]', '["leisure"="spa"]'] },
  shrine: { label: 'Shrines & temples', kind: 'shrine' as PlaceKind, filters: ['["amenity"="place_of_worship"]["religion"~"^(shinto|buddhist)$"]'] },
  attraction: { label: 'Attractions', kind: 'activity' as PlaceKind, filters: ['["tourism"~"^(attraction|museum)$"]'] },
  station: { label: 'Stations', kind: 'station' as PlaceKind, filters: ['["railway"="station"]'] }
} as const
export type NearbyCategory = keyof typeof NEARBY_CATEGORIES

export interface NearbyResult {
  name: string
  kind: PlaceKind
  category: NearbyCategory
  coord: LngLat
  distanceM: number
  website?: string
  phone?: string
  osmRef: string
}

export function buildNearbyQuery(center: LngLat, radius: number, categories: NearbyCategory[]): string {
  const parts = categories.flatMap((c) => NEARBY_CATEGORIES[c].filters.map((f) => `nwr${f}["name"](around:${radius},${center[1]},${center[0]});`))
  return `[out:json][timeout:25];(${parts.join('')});out center tags 120;`
}

export function parseNearby(data: { elements: any[] }, center: LngLat, categories: NearbyCategory[]): NearbyResult[] {
  const out: NearbyResult[] = []
  for (const el of data.elements ?? []) {
    const t = el.tags ?? {}
    const lng = el.lon ?? el.center?.lon
    const lat = el.lat ?? el.center?.lat
    if (lng === undefined || lat === undefined || !t.name) continue
    const cat = categories.find((c) => matches(c, t)) ?? categories[0]
    out.push({
      name: t['name:en'] ?? t.name, kind: NEARBY_CATEGORIES[cat].kind, category: cat, coord: [lng, lat],
      distanceM: Math.round(haversine(center, [lng, lat])),
      website: t.website ?? t['contact:website'], phone: t.phone ?? t['contact:phone'],
      osmRef: `${el.type}/${el.id}`
    })
  }
  return out.sort((a, b) => a.distanceM - b.distanceM)
}

function matches(cat: NearbyCategory, t: Record<string, string>): boolean {
  switch (cat) {
    case 'lodging': return /^(hotel|guest_house|hostel|motel|alpine_hut)$/.test(t.tourism ?? '')
    case 'food': return /^(restaurant|cafe)$/.test(t.amenity ?? '')
    case 'viewpoint': return t.tourism === 'viewpoint'
    case 'onsen': return t.amenity === 'public_bath' || t['bath:type'] === 'onsen' || t.leisure === 'spa'
    case 'shrine': return t.amenity === 'place_of_worship'
    case 'attraction': return /^(attraction|museum)$/.test(t.tourism ?? '')
    case 'station': return t.railway === 'station'
  }
}

export async function nearby(url: string, center: LngLat, radius: number, categories: NearbyCategory[]) {
  const data = await overpass(url, buildNearbyQuery(center, radius, categories))
  return parseNearby(data, center, categories)
}
