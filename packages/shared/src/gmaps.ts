import type { LngLat, PlaceKind } from './schema'

export interface ParsedMapsUrl {
  /** Place name taken from the /place/<name>/ segment. */
  name?: string
  /** The place's own position (the `!3d…!4d…` pair), else the map centre (`@lat,lng`) or a `q=lat,lng` query. */
  coord?: LngLat
  /** True when `coord` is the exact pin of the place and not just where the map was centred. */
  exact: boolean
  /** The `0x…:0x…` feature id of the place, when the link carries one. */
  ftid?: string
  /** maps.app.goo.gl / goo.gl/maps links: the server has to follow the redirect before it can read them. */
  short: boolean
}

const HOST = /^(?:[\w-]+\.)*google\.[a-z.]{2,6}$/i
const num = (s: string | undefined) => (s === undefined ? NaN : Number(s))
const valid = (lat: number, lng: number) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180

export function isShortMapsHost(host: string): boolean {
  return /^(maps\.app\.goo\.gl|goo\.gl)$/i.test(host)
}

/** Reads what a pasted Google Maps link says without calling Google. Returns undefined when it is not a Maps link. */
export function parseGoogleMapsUrl(input: string): ParsedMapsUrl | undefined {
  let u: URL
  try { u = new URL(input.trim()) } catch { return undefined }
  if (!/^https?:$/.test(u.protocol)) return undefined
  if (isShortMapsHost(u.hostname)) return { exact: false, short: true }
  const isMaps = (HOST.test(u.hostname) && u.pathname.startsWith('/maps')) || /^maps\.google\.[a-z.]+$/i.test(u.hostname)
  if (!isMaps) return undefined

  const path = decodeURIComponent(u.pathname)
  const out: ParsedMapsUrl = { exact: false, short: false }

  const place = /\/maps\/place\/([^/]+)/.exec(path)?.[1]
  if (place && !/^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/.test(place)) out.name = place.replace(/\+/g, ' ').trim() || undefined

  // The URL "data" part holds the real pin; raw string, because "!" and ":" are part of the format.
  const raw = u.pathname + u.search
  const ftid = /!1s(0x[0-9a-f]+:0x[0-9a-f]+)/i.exec(raw)?.[1]
  if (ftid) out.ftid = ftid
  const pin = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(raw)
  if (pin && valid(num(pin[1]), num(pin[2]))) { out.coord = [num(pin[2]), num(pin[1])]; out.exact = true; return out }

  const q = u.searchParams.get('query') ?? u.searchParams.get('q') ?? u.searchParams.get('ll') ?? (/\/maps\/place\/(-?\d[^/]*)/.exec(path)?.[1])
  const qm = q && /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(q)
  if (qm && valid(num(qm[1]), num(qm[2]))) { out.coord = [num(qm[2]), num(qm[1])]; out.exact = true; return out }

  const at = /@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(path)
  if (at && valid(num(at[1]), num(at[2]))) out.coord = [num(at[2]), num(at[1])]
  return out
}

/** Google's place category (English UI) → our place kind. `custom` when nothing matches. */
const CATEGORY_RULES: [RegExp, PlaceKind][] = [
  [/ryokan/, 'ryokan'],
  [/hotel|hostel|guest ?house|lodg|inn\b|resort|bed (and|&) breakfast|minshuku|capsule|apartment|vacation rental|villa/, 'lodging'],
  [/onsen|hot spring|public bath|bathhouse|sento|spa\b/, 'onsen'],
  [/cafe|café|coffee|tea house|bakery|dessert/, 'cafe'],
  [/restaurant|ramen|sushi|izakaya|noodle|diner|bar\b|pub\b|yakitori|tempura|food|eatery|udon|soba/, 'restaurant'],
  [/shrine|temple|church|cathedral|monastery|mosque/, 'shrine'],
  [/viewpoint|scenic|lookout|observation|overlook/, 'viewpoint'],
  [/trailhead|hiking area|trail/, 'trailhead'],
  [/bus (stop|station|terminal)|bus$/, 'busstop'],
  [/ferry|port\b|harbor|harbour|pier/, 'port'],
  [/airport|airfield/, 'airport'],
  [/cable car|ropeway|gondola|funicular|aerial tramway/, 'cablecar'],
  [/taxi/, 'taxi'],
  [/car rental|bicycle rental|bike rental|rental/, 'rental'],
  [/train station|railway station|subway station|metro station|tram stop|light rail|transit station|station$/, 'station'],
  [/atm|bank/, 'atm'],
  [/pharmacy|hospital|clinic|drugstore|doctor/, 'medical'],
  [/toilet|restroom/, 'toilets'],
  [/tourist information|visitor cent/, 'info'],
  [/store|shop|market|supermarket|convenience|mall|department/, 'shop'],
  [/museum|park\b|garden|castle|aquarium|zoo|attraction|landmark|theme park|monument|historical/, 'activity']
]
export function kindFromCategory(category: string | undefined): PlaceKind {
  const c = (category ?? '').toLowerCase().trim()
  if (!c) return 'custom'
  for (const [re, kind] of CATEGORY_RULES) if (re.test(c)) return kind
  return 'custom'
}
