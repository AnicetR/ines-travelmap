import {
  PLACE_TYPES, PLACE_TYPES_BY_ID, classifyTags, haversine, overpassFilters,
  type LngLat, type PlaceGroup, type PlaceKind, type PlaceType
} from '@tms/shared'
import { overpass } from './overpass'

/** Every searchable type of place, keyed by id (see packages/shared/src/place-types.ts). */
export const NEARBY_CATEGORIES: Record<string, { label: string; kind: PlaceKind; group: PlaceGroup }> =
  Object.fromEntries(PLACE_TYPES.map((t) => [t.id, { label: t.label, kind: t.kind, group: t.group }]))
export type NearbyCategory = string
export const isCategory = (id: string): boolean => PLACE_TYPES_BY_ID.has(id)

export interface NearbyResult {
  name: string
  /** Name in the local language (name:ja, else name), when it differs from `name`. */
  nameLocal?: string
  kind: PlaceKind
  category: NearbyCategory
  coord: LngLat
  distanceM: number
  website?: string
  phone?: string
  osmRef: string
}

const types = (ids: readonly string[]): PlaceType[] => ids.flatMap((id) => PLACE_TYPES_BY_ID.get(id) ?? [])
const unionOf = (ts: PlaceType[], where: string) =>
  ts.flatMap((t) => overpassFilters(t).map((f) => `nwr${f}${t.named === false ? '' : '["name"]'}${where};`)).join('')

export function buildNearbyQuery(center: LngLat, radius: number, categories: readonly NearbyCategory[]): string {
  return `[out:json][timeout:25];(${unionOf(types(categories), `(around:${radius},${center[1]},${center[0]})`)});out center tags 300;`
}

/** Escapes text for an Overpass case-insensitive regex inside a double-quoted string. */
export function overpassRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

/**
 * "Find a bus stop called Motosu": places of the chosen types whose English, Japanese or local name contains
 * the text, within `radius` of `near`.
 */
export function buildNameSearchQuery(text: string, near: LngLat, radius: number, categories: readonly NearbyCategory[]): string {
  const where = `[~"^name(:en|:ja)?$"~"${overpassRegex(text)}",i](around:${radius},${near[1]},${near[0]})`
  const parts = types(categories).flatMap((t) => overpassFilters(t).map((f) => `nwr${f}${where};`)).join('')
  return `[out:json][timeout:15];(${parts});out center tags 60;`
}

export function parseNearby(data: { elements: any[] }, center: LngLat, categories: readonly NearbyCategory[]): NearbyResult[] {
  const out: NearbyResult[] = []
  const seen = new Set<string>()
  for (const el of data.elements ?? []) {
    const t: Record<string, string> = el.tags ?? {}
    const lng = el.lon ?? el.center?.lon
    const lat = el.lat ?? el.center?.lat
    if (lng === undefined || lat === undefined) continue
    const type = classifyTags(t, categories) ?? types(categories)[0]
    if (!type) continue
    const label = t['name:en'] ?? t.name ?? t.brand ?? t.operator
    if (!label && type.named !== false) continue
    const name = label ?? type.unnamed ?? type.label
    const local = t['name:ja'] ?? t.name
    const ref = `${el.type}/${el.id}`
    if (seen.has(ref)) continue
    seen.add(ref)
    out.push({
      name, nameLocal: local && local !== name ? local : undefined, kind: type.kind, category: type.id, coord: [lng, lat],
      distanceM: Math.round(haversine(center, [lng, lat])),
      website: t.website ?? t['contact:website'], phone: t.phone ?? t['contact:phone'],
      osmRef: ref
    })
  }
  out.sort((a, b) => a.distanceM - b.distanceM)
  return dedupe(out)
}

/** A station has a dozen bus bays and a shop chain mapped twice: keep the nearest of same-named places within 150 m. */
function dedupe(sorted: NearbyResult[]): NearbyResult[] {
  const kept: NearbyResult[] = []
  for (const r of sorted) {
    const key = r.name.toLowerCase()
    if (kept.some((k) => k.kind === r.kind && k.name.toLowerCase() === key && haversine(k.coord, r.coord) < 150)) continue
    kept.push(r)
  }
  return kept
}

export async function nearby(url: string, center: LngLat, radius: number, categories: readonly NearbyCategory[]) {
  const data = await overpass(url, buildNearbyQuery(center, radius, categories), 30000)
  return parseNearby(data, center, categories)
}

/** Name search restricted to some types of place (bus stops, ports, …), around a point. */
export async function searchByType(url: string, text: string, near: LngLat, categories: readonly NearbyCategory[], radius = 60_000) {
  const data = await overpass(url, buildNameSearchQuery(text.trim(), near, radius, categories), 15000)
  return parseNearby(data, near, categories).slice(0, 12)
}
