import type { LngLat, PlaceKind } from '@tms/shared'
import { getJson } from '../http'

export interface SearchResult {
  name: string
  coord: LngLat
  /** Name in the local language, when it differs from `name`. */
  nameLocal?: string
  address?: string
  addressLocal?: string
  kind: PlaceKind
  osmRef?: string
}

function guessKind(p: Record<string, any>): PlaceKind {
  const k = `${p.osm_key}=${p.osm_value}`
  if (/^tourism=(hotel|guest_house|hostel|motel|alpine_hut|apartment)$/.test(k)) return 'lodging'
  if (/^amenity=(restaurant|fast_food|food_court)$/.test(k)) return 'restaurant'
  if (/^amenity=(cafe|bar)$/.test(k)) return 'cafe'
  if (k === 'tourism=viewpoint') return 'viewpoint'
  if (/^railway=(station|halt)$/.test(k) || /^(public_transport=station|building=train_station|amenity=bus_station)$/.test(k)) return 'station'
  if (k === 'amenity=place_of_worship') return 'shrine'
  if (/^(amenity=public_bath|leisure=spa)$/.test(k)) return 'onsen'
  if (p.osm_key === 'shop') return 'shop'
  if (/^tourism=(attraction|museum)$/.test(k)) return 'activity'
  return 'custom'
}

function toResult(f: any, q: string): SearchResult {
  const p = f.properties ?? {}
  const addr = [p.street && `${p.housenumber ? p.housenumber + ' ' : ''}${p.street}`, p.district, p.city ?? p.town ?? p.village, p.state, p.country].filter(Boolean).join(', ')
  const t = { N: 'node', W: 'way', R: 'relation' }[p.osm_type as string]
  return {
    name: p.name ?? addr ?? q, coord: f.geometry.coordinates.slice(0, 2) as LngLat, address: addr || undefined,
    kind: guessKind(p), osmRef: t && p.osm_id ? `${t}/${p.osm_id}` : undefined
  }
}

const hasKana = (s: string) => /[\u3040-\u30ff\u3400-\u9fff]/.test(s)

/** Merge two result lists describing the same OSM objects: English name from one, local name from the other. */
export function mergeBilingual(en: SearchResult[], local: SearchResult[]): SearchResult[] {
  const key = (r: SearchResult) => r.osmRef ?? `${r.coord[0].toFixed(4)},${r.coord[1].toFixed(4)}`
  const localByKey = new Map(local.map((r) => [key(r), r]))
  const out: SearchResult[] = []
  const used = new Set<string>()
  const push = (r: SearchResult, l?: SearchResult) => {
    const k = key(r)
    if (used.has(k)) return
    used.add(k)
    const nameLocal = l && l.name !== r.name ? l.name : undefined
    out.push({ ...r, nameLocal, address: r.address ?? l?.address, addressLocal: l?.address && l.address !== r.address ? l.address : undefined })
  }
  for (const r of en) push(r, localByKey.get(key(r)))
  for (const r of local) push(r, r) // local-only hits (name stays as is)
  return out.slice(0, 10)
}

/**
 * Search in English and in the local language at once. Typing either "Hakone-Yumoto Station"
 * or "箱根湯本駅" finds the same place, and every result carries both names.
 */
export async function searchPlaces(baseUrl: string, q: string, near?: LngLat): Promise<SearchResult[]> {
  const base = baseUrl.replace(/\/$/, '')
  const run = async (lang: 'en' | 'default') => {
    const params = new URLSearchParams({ q, limit: '8', lang })
    if (near) { params.set('lon', String(near[0])); params.set('lat', String(near[1])) }
    const data = await getJson<{ features: any[] }>(`${base}/api/?${params}`)
    return data.features.map((f) => toResult(f, q))
  }
  const [en, local] = await Promise.allSettled([run('en'), run('default')])
  if (en.status === 'fulfilled' || local.status === 'fulfilled') {
    return mergeBilingual(en.status === 'fulfilled' ? en.value : [], local.status === 'fulfilled' ? local.value : [])
  }
  return searchNominatim(q)
}

async function searchNominatim(q: string): Promise<SearchResult[]> {
  const run = async (lang: string) => {
    const params = new URLSearchParams({ q, format: 'jsonv2', limit: '8', addressdetails: '0', 'accept-language': lang })
    const data = await getJson<any[]>(`https://nominatim.openstreetmap.org/search?${params}`)
    return data.map((r): SearchResult => ({
      name: r.name || String(r.display_name).split(',')[0], coord: [Number(r.lon), Number(r.lat)] as LngLat,
      address: r.display_name, kind: 'custom' as PlaceKind, osmRef: r.osm_type && r.osm_id ? `${r.osm_type}/${r.osm_id}` : undefined
    }))
  }
  const [en, ja] = await Promise.allSettled([run('en'), run('ja')])
  return mergeBilingual(en.status === 'fulfilled' ? en.value : [], ja.status === 'fulfilled' ? ja.value : [])
}
void hasKana
