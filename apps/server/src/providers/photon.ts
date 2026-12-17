import type { LngLat, PlaceKind } from '@tms/shared'
import { getJson } from '../http'

export interface SearchResult {
  name: string
  coord: LngLat
  address?: string
  kind: PlaceKind
  osmRef?: string
}

function guessKind(p: Record<string, any>): PlaceKind {
  const k = `${p.osm_key}=${p.osm_value}`
  if (/^tourism=(hotel|guest_house|hostel|motel|alpine_hut|apartment)$/.test(k)) return 'lodging'
  if (/^amenity=(restaurant|fast_food|food_court)$/.test(k)) return 'restaurant'
  if (/^amenity=(cafe|bar)$/.test(k)) return 'cafe'
  if (k === 'tourism=viewpoint') return 'viewpoint'
  if (/^railway=(station|halt)$/.test(k) || k === 'public_transport=station') return 'station'
  if (k === 'amenity=place_of_worship') return 'shrine'
  if (/^(amenity=public_bath|leisure=spa)$/.test(k)) return 'onsen'
  if (p.osm_key === 'shop') return 'shop'
  if (/^tourism=(attraction|museum)$/.test(k)) return 'activity'
  return 'custom'
}

export async function searchPlaces(baseUrl: string, q: string, near?: LngLat): Promise<SearchResult[]> {
  const params = new URLSearchParams({ q, limit: '8' })
  if (near) { params.set('lon', String(near[0])); params.set('lat', String(near[1])) }
  try {
    const data = await getJson<{ features: any[] }>(`${baseUrl.replace(/\/$/, '')}/api/?${params}`)
    return data.features.map((f) => {
      const p = f.properties ?? {}
      const addr = [p.street && `${p.housenumber ? p.housenumber + ' ' : ''}${p.street}`, p.district, p.city ?? p.town ?? p.village, p.state, p.country].filter(Boolean).join(', ')
      const t = { N: 'node', W: 'way', R: 'relation' }[p.osm_type as string]
      return {
        name: p.name ?? addr ?? q, coord: f.geometry.coordinates.slice(0, 2) as LngLat, address: addr || undefined,
        kind: guessKind(p), osmRef: t && p.osm_id ? `${t}/${p.osm_id}` : undefined
      }
    })
  } catch {
    return searchNominatim(q)
  }
}

async function searchNominatim(q: string): Promise<SearchResult[]> {
  const params = new URLSearchParams({ q, format: 'jsonv2', limit: '8', addressdetails: '0' })
  const data = await getJson<any[]>(`https://nominatim.openstreetmap.org/search?${params}`)
  return data.map((r) => ({
    name: r.name || String(r.display_name).split(',')[0], coord: [Number(r.lon), Number(r.lat)] as LngLat,
    address: r.display_name, kind: 'custom' as PlaceKind, osmRef: r.osm_type && r.osm_id ? `${r.osm_type}/${r.osm_id}` : undefined
  }))
}
