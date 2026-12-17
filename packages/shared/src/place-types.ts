import type { PlaceKind } from './schema'

/**
 * Everything a trip might need to find on the map, in one catalog. The same definitions drive
 * the Nearby search (Overpass filters), the name search (Photon filters and kind guessing),
 * the tag matching of results, and the place kinds shown as pins.
 */

/** All entries must match: `{ amenity: 'place_of_worship', religion: ['shinto', 'buddhist'] }`. */
export type TagRule = Record<string, string | string[]>

export type PlaceGroup = 'transport' | 'stay' | 'eat' | 'see' | 'services'

export const PLACE_GROUP_LABELS: Record<PlaceGroup, string> = {
  transport: 'Getting around', stay: 'Stay', eat: 'Eat & drink', see: 'See & do', services: 'Services'
}

export interface PlaceType {
  id: string
  group: PlaceGroup
  label: string
  kind: PlaceKind
  /** A place of this type matches any of these rules. */
  any: TagRule[]
  /** Extra rules used only to recognise search results; not queried. A value of '*' means any value. */
  guess?: TagRule[]
  /** Toilets, ATMs and taxi stands rarely have names; Nearby must not require one. Default true. */
  named?: boolean
  /** Name given to a result that has none (only for types with `named: false`). */
  unnamed?: string
}

export const PLACE_TYPES: readonly PlaceType[] = [
  // getting around
  { id: 'train', group: 'transport', label: 'Train & tram stations', kind: 'station',
    any: [{ railway: ['station', 'halt', 'tram_stop'] }], guess: [{ building: 'train_station' }, { public_transport: 'station' }] },
  { id: 'bus', group: 'transport', label: 'Bus stops & terminals', kind: 'busstop',
    any: [{ highway: 'bus_stop' }, { amenity: 'bus_station' }] },
  { id: 'ferry', group: 'transport', label: 'Ports & ferry terminals', kind: 'port',
    any: [{ amenity: 'ferry_terminal' }, { landuse: 'port' }, { harbour: 'yes' }] },
  { id: 'cablecar', group: 'transport', label: 'Cable cars & ropeways', kind: 'cablecar',
    any: [{ aerialway: 'station' }], guess: [{ aerialway: ['gondola', 'cable_car', 'chair_lift', 'funicular'] }] },
  { id: 'airport', group: 'transport', label: 'Airports', kind: 'airport',
    any: [{ aeroway: 'aerodrome' }, { aeroway: 'terminal' }] },
  { id: 'taxi', group: 'transport', label: 'Taxi stands', kind: 'taxi', any: [{ amenity: 'taxi' }], named: false, unnamed: 'Taxi stand' },
  { id: 'rental', group: 'transport', label: 'Car & bike rental', kind: 'rental',
    any: [{ amenity: ['car_rental', 'bicycle_rental', 'motorcycle_rental'] }] },
  { id: 'trailhead', group: 'transport', label: 'Trailheads', kind: 'trailhead', any: [{ highway: 'trailhead' }] },
  // stay
  { id: 'lodging', group: 'stay', label: 'Hotels & lodging', kind: 'lodging',
    any: [{ tourism: ['hotel', 'guest_house', 'hostel', 'motel', 'alpine_hut', 'camp_site', 'chalet'] }], guess: [{ tourism: 'apartment' }] },
  // eat
  { id: 'restaurant', group: 'eat', label: 'Restaurants', kind: 'restaurant',
    any: [{ amenity: ['restaurant', 'fast_food', 'food_court'] }] },
  { id: 'cafe', group: 'eat', label: 'Cafés & bars', kind: 'cafe', any: [{ amenity: ['cafe', 'bar'] }] },
  // see & do
  { id: 'viewpoint', group: 'see', label: 'Viewpoints, peaks & waterfalls', kind: 'viewpoint',
    any: [{ tourism: 'viewpoint' }, { natural: ['peak', 'volcano'] }, { waterway: 'waterfall' }] },
  { id: 'onsen', group: 'see', label: 'Onsen & baths', kind: 'onsen',
    any: [{ amenity: 'public_bath' }, { 'bath:type': 'onsen' }, { leisure: 'spa' }, { natural: 'hot_spring' }] },
  { id: 'shrine', group: 'see', label: 'Shrines & temples', kind: 'shrine',
    any: [{ amenity: 'place_of_worship', religion: ['shinto', 'buddhist'] }] },
  { id: 'attraction', group: 'see', label: 'Attractions & museums', kind: 'activity',
    any: [{ tourism: ['attraction', 'museum', 'gallery', 'theme_park', 'zoo', 'aquarium'] }] },
  // services
  { id: 'shop', group: 'services', label: 'Shops & supermarkets', kind: 'shop',
    any: [{ shop: ['convenience', 'supermarket', 'department_store', 'mall', 'gift'] }], guess: [{ shop: '*' }] },
  { id: 'atm', group: 'services', label: 'ATMs, banks & post offices', kind: 'atm',
    any: [{ amenity: ['atm', 'bank', 'post_office'] }], named: false, unnamed: 'ATM / post office' },
  { id: 'medical', group: 'services', label: 'Pharmacies & hospitals', kind: 'medical',
    any: [{ amenity: ['pharmacy', 'hospital', 'clinic'] }] },
  { id: 'toilets', group: 'services', label: 'Toilets', kind: 'toilets', any: [{ amenity: 'toilets' }], named: false, unnamed: 'Toilets' },
  { id: 'info', group: 'services', label: 'Tourist information', kind: 'info',
    any: [{ tourism: 'information', information: 'office' }], guess: [{ tourism: 'information' }] }
]

export const PLACE_TYPES_BY_ID: ReadonlyMap<string, PlaceType> = new Map(PLACE_TYPES.map((t) => [t.id, t]))

const values = (v: string | string[]) => (Array.isArray(v) ? v : [v])

/** Overpass tag filters for one rule: `["amenity"~"^(restaurant|cafe)$"]["religion"="shinto"]`. */
export function ruleFilter(rule: TagRule): string {
  return Object.entries(rule)
    .map(([k, v]) => (Array.isArray(v) ? `["${k}"~"^(${v.join('|')})$"]` : `["${k}"="${v}"]`))
    .join('')
}

/** One Overpass filter per rule of the type (to be ORed in a union). */
export function overpassFilters(type: PlaceType): string[] {
  return type.any.map(ruleFilter)
}

export function ruleMatches(rule: TagRule, tags: Record<string, string>): boolean {
  return Object.entries(rule).every(([k, v]) => {
    const t = tags[k]
    return t !== undefined && (v === '*' || values(v).includes(t))
  })
}

export function typeMatches(type: PlaceType, tags: Record<string, string>): boolean {
  return type.any.some((r) => ruleMatches(r, tags))
}

/** The first of `ids` (default: all types) whose rules match the tags. */
export function classifyTags(tags: Record<string, string>, ids?: readonly string[]): PlaceType | undefined {
  const pool = ids ? PLACE_TYPES.filter((t) => ids.includes(t.id)) : PLACE_TYPES
  return pool.find((t) => typeMatches(t, tags))
}

/**
 * The kind for a search result that only reports its main tag (Photon gives `osm_key` and `osm_value`).
 * A rule counts when its first tag is that one, so "tourism=information + information=office" still
 * recognises a plain tourism=information result.
 */
export function kindFromMainTag(key: string, value: string): PlaceKind {
  for (const t of PLACE_TYPES) {
    for (const r of [...t.any, ...(t.guess ?? [])]) {
      const [k, v] = Object.entries(r)[0]
      if (k === key && (v === '*' || values(v).includes(value))) return t.kind
    }
  }
  return 'custom'
}

/** `key:value` filters (Photon `osm_tag`) that find places of this type by name. Several are alternatives. */
export function photonTags(type: PlaceType): string[] {
  const out = new Set<string>()
  for (const r of type.any) {
    const [k, v] = Object.entries(r)[0]
    for (const val of values(v)) out.add(`${k}:${val}`)
  }
  return [...out]
}
