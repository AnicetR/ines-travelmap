import { z } from 'zod'
import { nanoid } from 'nanoid'
import {
  LegModeSchema, LngLatSchema, PlaceKindSchema, StatsDisplaySchema, ascentDescent, formatDistance, googleMapsUrl, hikeDurationS,
  PLACE_GROUP_LABELS, PLACE_TYPES, legInputHash, pathDistance, type Coord, type Day, type Leg, type Place, type Trip
} from '@tms/shared'
import { deleteTrip, getTrip, listTrips, saveTrip, type Db } from './db'
import type { Settings } from './settings'
import { routeLeg } from './providers/router'
import { addElevation } from './providers/elevation'
import { searchPlaces } from './providers/photon'
import { isCategory, nearby, searchByType } from './providers/nearby'
import { exportTrip } from './exporter'

export interface ToolCtx {
  db: Db
  settings: () => Settings
  overpass: (q: string) => Promise<any>
  photosDir: string
  exportsDir: string
  viewerDist: string
}

export interface Tool<S extends z.ZodTypeAny = z.ZodTypeAny> {
  name: string
  description: string
  input: S
  run: (args: z.infer<S>, ctx: ToolCtx) => Promise<unknown>
}
const tool = <S extends z.ZodTypeAny>(t: Tool<S>) => t as unknown as Tool

// ---------------------------------------------------------------- helpers

function load(ctx: ToolCtx, id: string): Trip {
  const t = getTrip(ctx.db, id)
  if (!t) throw new Error(`No trip with id "${id}". Use list_trips to see ids.`)
  return t
}
function dayOf(t: Trip, id: string): Day {
  const d = t.days.find((x) => x.id === id)
  if (!d) throw new Error(`No day "${id}" in this trip. Days: ${t.days.map((x) => `${x.id} (${x.title})`).join(', ') || 'none'}`)
  return d
}
function findPlace(t: Trip, id: string): Place | undefined {
  for (const d of t.days) for (const it of d.items) if (it.type === 'place' && it.place.id === id) return it.place
}
function findLeg(t: Trip, id: string): { leg: Leg; day: Day } | undefined {
  for (const d of t.days) for (const it of d.items) if (it.type === 'leg' && it.leg.id === id) return { leg: it.leg, day: d }
}
function updatePlaceEverywhere(t: Trip, id: string, patch: Partial<Place>) {
  let n = 0
  for (const d of t.days) for (const it of d.items) if (it.type === 'place' && it.place.id === id) { Object.assign(it.place, patch); n++ }
  if (!n) throw new Error(`No place "${id}" in this trip.`)
}

/** Compact, readable outline of a trip with the ids an agent needs for follow-up calls. */
export function outline(t: Trip): string {
  const out = [`Trip ${t.id} "${t.title}" (slug ${t.slug}) · ${t.days.length} day(s) · updated ${t.updatedAt}`]
  t.days.forEach((d, i) => {
    out.push(`Day ${i + 1} [${d.id}] "${d.title}"${d.date ? ` ${d.date}` : ''}${d.summary ? ` — ${d.summary.replace(/\s+/g, ' ').slice(0, 120)}` : ''}`)
    for (const it of d.items) {
      if (it.type === 'place') {
        const p = it.place
        out.push(`  ${p.independent ? '◦ marker' : '• place'} [${p.id}] ${p.name}${p.nameLocal ? ` / ${p.nameLocal}` : ''} (${p.kind}) ${p.coord[1].toFixed(5)},${p.coord[0].toFixed(5)}`)
      } else {
        const l = it.leg
        out.push(`    ↳ leg [${l.id}] ${l.mode}${l.label ? ` "${l.label}"` : ''} ${formatDistance(l.distanceM)} path=${l.path.source}${l.path.provider ? `/${l.path.provider}` : ''} (${l.path.coords.length} pts)${l.ascentM !== undefined ? ` ↑${l.ascentM}m ↓${l.descentM}m` : ''}`)
      }
    }
  })
  return out.join('\n')
}

async function applyRoute(leg: Leg, from: Place, to: Place, ctx: ToolCtx): Promise<string | undefined> {
  const r = await routeLeg(leg.mode, [from.coord, ...leg.via, to.coord], ctx.settings(), { overpass: ctx.overpass })
  leg.path = { source: r.source, provider: r.provider, coords: r.coords as Coord[], inputHash: legInputHash(leg, from.coord, to.coord) }
  leg.distanceM = r.distanceM
  leg.durationS = r.durationS
  leg.ascentM = r.ascentM
  leg.descentM = r.descentM
  return r.warning
}

async function withElevation(leg: Leg) {
  if (leg.mode !== 'hike' && leg.mode !== 'walk') return
  const coords = await addElevation(leg.path.coords as Coord[])
  if (!coords.some((c) => c[2] !== undefined)) return
  leg.path.coords = coords
  const ad = ascentDescent(coords)
  leg.ascentM = ad.ascent
  leg.descentM = ad.descent
  if (leg.mode === 'hike') leg.durationS = hikeDurationS(leg.distanceM, ad.ascent, ad.descent)
}

const TYPE_IDS = (Object.keys(PLACE_GROUP_LABELS) as (keyof typeof PLACE_GROUP_LABELS)[])
  .map((g) => `${PLACE_GROUP_LABELS[g]}: ${PLACE_TYPES.filter((t) => t.group === g).map((t) => t.id).join(', ')}`).join('; ')

const TripId = z.string().describe('Trip id from list_trips')
const DayId = z.string().describe('Day id from get_trip')
const Lng = z.number().min(-180).max(180).describe('Longitude')
const Lat = z.number().min(-90).max(90).describe('Latitude')

// ---------------------------------------------------------------- tools

export const tools: Tool[] = [
  tool({
    name: 'list_trips',
    description: 'List all trips in Trip Map Studio with their ids, titles and sizes.',
    input: z.object({}),
    run: async (_a, ctx) => listTrips(ctx.db)
  }),

  tool({
    name: 'get_trip',
    description: 'Read a trip. detail "outline" (default) gives a compact list of days, places and legs with their ids; "full" returns the whole JSON including every path coordinate (large).',
    input: z.object({ tripId: TripId, detail: z.enum(['outline', 'full']).default('outline') }),
    run: async (a, ctx) => {
      const t = load(ctx, a.tripId)
      return a.detail === 'full' ? t : outline(t)
    }
  }),

  tool({
    name: 'create_trip',
    description: 'Create an empty trip.',
    input: z.object({
      title: z.string().min(1), intro: z.string().optional().describe('Markdown introduction'), slug: z.string().optional(),
      ctaLabel: z.string().optional(), ctaUrl: z.string().optional()
    }),
    run: async (a, ctx) => {
      const slug = a.slug ?? (a.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'trip')
      const t: Trip = {
        id: nanoid(10), slug, title: a.title, intro: a.intro ?? '', days: [], showStats: { distance: false, duration: false, elevation: false }, updatedAt: new Date().toISOString(),
        ...(a.ctaLabel && a.ctaUrl ? { cta: { label: a.ctaLabel, url: a.ctaUrl } } : {})
      }
      return outline(saveTrip(ctx.db, t))
    }
  }),

  tool({
    name: 'update_trip',
    description: 'Change a trip\'s title, introduction (markdown), slug (export folder name), quote button, the password visitors must enter, or which leg figures (distance, duration, elevation) the customer site shows. Pass password "" to remove the password.',
    input: z.object({
      tripId: TripId, title: z.string().optional(), intro: z.string().optional(), slug: z.string().optional(),
      ctaLabel: z.string().optional(), ctaUrl: z.string().optional(), password: z.string().optional(),
      showStats: StatsDisplaySchema.partial().optional().describe('Which leg figures the customer site shows: distance, duration, elevation (all off by default)')
    }),
    run: async (a, ctx) => {
      const t = load(ctx, a.tripId)
      if (a.title !== undefined) t.title = a.title
      if (a.intro !== undefined) t.intro = a.intro
      if (a.slug !== undefined) t.slug = a.slug
      if (a.ctaLabel !== undefined || a.ctaUrl !== undefined) t.cta = { label: a.ctaLabel ?? t.cta?.label ?? 'View Quote', url: a.ctaUrl ?? t.cta?.url ?? '' }
      if (a.password !== undefined) t.password = a.password || undefined
      if (a.showStats) t.showStats = { ...t.showStats, ...a.showStats }
      return outline(saveTrip(ctx.db, t))
    }
  }),

  tool({
    name: 'delete_trip',
    description: 'Permanently delete a trip. This cannot be undone; only call it when the user has asked for it.',
    input: z.object({ tripId: TripId, confirmTitle: z.string().describe('The exact trip title, as a safety check') }),
    run: async (a, ctx) => {
      const t = load(ctx, a.tripId)
      if (t.title !== a.confirmTitle) throw new Error(`confirmTitle does not match the trip title "${t.title}".`)
      deleteTrip(ctx.db, a.tripId)
      return `Deleted "${t.title}".`
    }
  }),

  tool({
    name: 'add_day',
    description: 'Add a day to a trip (at the end, or after another day).',
    input: z.object({
      tripId: TripId, title: z.string().describe('Uppercase style like "ODAWARA–HAKONE"'), date: z.string().optional().describe('YYYY-MM-DD'),
      summary: z.string().optional().describe('Markdown bullets'), afterDayId: z.string().optional()
    }),
    run: async (a, ctx) => {
      const t = load(ctx, a.tripId)
      const d: Day = { id: nanoid(10), title: a.title, date: a.date, summary: a.summary ?? '', items: [] }
      const at = a.afterDayId ? t.days.findIndex((x) => x.id === a.afterDayId) + 1 : t.days.length
      t.days.splice(at, 0, d)
      saveTrip(ctx.db, t)
      return `Added day ${d.id}.\n${outline(t)}`
    }
  }),

  tool({
    name: 'update_day',
    description: 'Change a day\'s title, date or summary.',
    input: z.object({ tripId: TripId, dayId: DayId, title: z.string().optional(), date: z.string().optional(), summary: z.string().optional() }),
    run: async (a, ctx) => {
      const t = load(ctx, a.tripId)
      const d = dayOf(t, a.dayId)
      if (a.title !== undefined) d.title = a.title
      if (a.date !== undefined) d.date = a.date || undefined
      if (a.summary !== undefined) d.summary = a.summary
      saveTrip(ctx.db, t)
      return outline(t)
    }
  }),

  tool({
    name: 'remove_day',
    description: 'Remove a day and everything in it.',
    input: z.object({ tripId: TripId, dayId: DayId }),
    run: async (a, ctx) => {
      const t = load(ctx, a.tripId)
      dayOf(t, a.dayId)
      t.days = t.days.filter((d) => d.id !== a.dayId)
      saveTrip(ctx.db, t)
      return outline(t)
    }
  }),

  tool({
    name: 'add_place',
    description: 'Add a place to a day. Set independent true for a marker: a point of interest along a leg (a viewpoint on a hike from A to B) that shows its own photo and description but is not an end of any leg, so the leg stays whole. Either give a new place (name, kind, lng, lat) or reuse one already in the trip with existingPlaceId (for example the hotel that ends one day and starts the next). Use search_places first to get accurate coordinates and the Japanese/local name.',
    input: z.object({
      tripId: TripId, dayId: DayId, existingPlaceId: z.string().optional(),
      name: z.string().optional().describe('English name'), nameLocal: z.string().optional().describe('Local-language name, e.g. Japanese'),
      kind: PlaceKindSchema.optional(), lng: Lng.optional(), lat: Lat.optional(),
      description: z.string().optional().describe('Markdown'), highlight: z.string().optional().describe('Short badge, e.g. "Selected lodging"'),
      address: z.string().optional(), website: z.string().optional(), phone: z.string().optional(), osmRef: z.string().optional(),
      independent: z.boolean().optional().describe('Independent marker: shown on the map and in the day, but never connected by a leg'),
      position: z.number().int().min(0).optional().describe('Index in the day; default end')
    }),
    run: async (a, ctx) => {
      const t = load(ctx, a.tripId)
      const d = dayOf(t, a.dayId)
      let p: Place
      if (a.existingPlaceId) {
        const src = findPlace(t, a.existingPlaceId)
        if (!src) throw new Error(`No place "${a.existingPlaceId}" in this trip.`)
        p = JSON.parse(JSON.stringify(src))
        if (a.independent !== undefined) p.independent = a.independent || undefined
      } else {
        if (!a.name || a.lng === undefined || a.lat === undefined) throw new Error('A new place needs name, lng and lat.')
        p = {
          id: nanoid(10), kind: a.kind ?? 'custom', name: a.name, nameLocal: a.nameLocal, coord: [a.lng, a.lat], photoIds: [],
          description: a.description, highlight: a.highlight, address: a.address, website: a.website, phone: a.phone,
          googleMapsUrl: a.independent ? undefined : googleMapsUrl(a.name), osmRef: a.osmRef, independent: a.independent || undefined
        }
      }
      d.items.splice(a.position ?? d.items.length, 0, { type: 'place', place: p })
      saveTrip(ctx.db, t)
      return `Added place ${p.id} "${p.name}" to day ${d.id}.`
    }
  }),

  tool({
    name: 'update_place',
    description: 'Edit a place. Changes apply everywhere the place appears (a hotel shared by two days is one place). Moving it does not re-route legs; call reroute_leg for those.',
    input: z.object({
      tripId: TripId, placeId: z.string(), name: z.string().optional(), nameLocal: z.string().optional(), kind: PlaceKindSchema.optional(),
      lng: Lng.optional(), lat: Lat.optional(), description: z.string().optional(), highlight: z.string().optional(),
      address: z.string().optional(), website: z.string().optional(), phone: z.string().optional(), googleMapsUrl: z.string().optional(),
      independent: z.boolean().optional().describe('Turn the place into an independent marker (true) or back into a normal stop (false). A place that a leg touches cannot become a marker.')
    }),
    run: async (a, ctx) => {
      const t = load(ctx, a.tripId)
      const { tripId: _t, placeId, lng, lat, ...rest } = a
      const patch: Partial<Place> = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined))
      if (lng !== undefined || lat !== undefined) {
        const cur = findPlace(t, placeId)
        if (!cur) throw new Error(`No place "${placeId}".`)
        patch.coord = [lng ?? cur.coord[0], lat ?? cur.coord[1]]
      }
      if (a.independent) {
        const used = t.days.some((d) => d.items.some((it) => it.type === 'leg' && (it.leg.fromPlaceId === placeId || it.leg.toPlaceId === placeId)))
        if (used) throw new Error('A leg starts or ends at this place, so it cannot be an independent marker. Remove the leg first.')
      }
      if (a.independent === false) patch.independent = undefined
      updatePlaceEverywhere(t, placeId, patch)
      saveTrip(ctx.db, t)
      return `Updated place ${placeId}.`
    }
  }),

  tool({
    name: 'remove_item',
    description: 'Remove a place or a leg from a day. Removing a place also removes that day\'s legs that touch it.',
    input: z.object({ tripId: TripId, dayId: DayId, itemId: z.string().describe('Place id or leg id') }),
    run: async (a, ctx) => {
      const t = load(ctx, a.tripId)
      const d = dayOf(t, a.dayId)
      d.items = d.items.filter((it) => (it.type === 'place' ? it.place.id !== a.itemId : it.leg.id !== a.itemId))
      d.items = d.items.filter((it) => it.type !== 'leg' || (it.leg.fromPlaceId !== a.itemId && it.leg.toPlaceId !== a.itemId))
      saveTrip(ctx.db, t)
      return outline(t)
    }
  }),

  tool({
    name: 'add_leg',
    description: 'Connect two places of a day with a leg (hike, walk, bike, car, taxi, train, bus, ferry, cablecar, flight). geometry "route" follows real roads/trails/rails using the app\'s free routers (OSRM, Valhalla, Overpass; one request every 1.5 s, so it can take a few seconds); "straight" draws a straight line; "custom" uses the path coordinates you supply in coords (like importing a GPX track), kept exactly as given. Hike and walk legs get elevation, ascent, descent and a DIN 33466 time.',
    input: z.object({
      tripId: TripId, dayId: DayId, fromPlaceId: z.string(), toPlaceId: z.string(), mode: LegModeSchema,
      geometry: z.enum(['route', 'straight', 'custom']).default('route'),
      coords: z.array(z.tuple([z.number(), z.number()])).optional().describe('For geometry "custom": [lng, lat] points from the first place to the second'),
      via: z.array(LngLatSchema).default([]).describe('[lng, lat] points to route through'),
      label: z.string().optional(), note: z.string().optional(), distanceLabel: z.string().optional()
    }),
    run: async (a, ctx) => {
      const t = load(ctx, a.tripId)
      const d = dayOf(t, a.dayId)
      const from = findPlace(t, a.fromPlaceId), to = findPlace(t, a.toPlaceId)
      if (!from || !to) throw new Error('fromPlaceId and toPlaceId must be places already in the trip.')
      if (from.independent || to.independent) throw new Error('Independent markers cannot be the end of a leg. Connect the real stops, and keep the marker as a point along the leg.')
      const leg: Leg = {
        id: nanoid(10), mode: a.mode, fromPlaceId: from.id, toPlaceId: to.id, via: a.via, label: a.label, note: a.note, distanceLabel: a.distanceLabel,
        path: { source: 'straight', coords: [from.coord, ...a.via, to.coord] as Coord[], inputHash: '' }, distanceM: 0
      }
      leg.distanceM = pathDistance(leg.path.coords)
      let warning: string | undefined
      if (a.geometry === 'route') warning = await applyRoute(leg, from, to, ctx)
      else if (a.geometry === 'custom') {
        if (!a.coords || a.coords.length < 2) throw new Error('geometry "custom" needs coords with at least two [lng, lat] points.')
        leg.path = { source: 'imported', coords: a.coords as Coord[], inputHash: legInputHash(leg, from.coord, to.coord) }
        leg.distanceM = pathDistance(leg.path.coords)
        await withElevation(leg)
      }
      const fi = d.items.findIndex((it) => it.type === 'place' && it.place.id === from.id)
      const ti = d.items.findIndex((it) => it.type === 'place' && it.place.id === to.id)
      if (fi >= 0 && ti === fi + 1) d.items.splice(ti, 0, { type: 'leg', leg })
      else d.items.push({ type: 'leg', leg })
      saveTrip(ctx.db, t)
      return `Added leg ${leg.id}: ${leg.mode} ${formatDistance(leg.distanceM)}, path ${leg.path.source}${leg.path.provider ? '/' + leg.path.provider : ''}.${warning ? ` Warning: ${warning}` : ''}`
    }
  }),

  tool({
    name: 'update_leg',
    description: 'Edit a leg. Changing the mode re-routes the leg only when its path came from a router or is a straight line; imported KML, GPX and hand-drawn geometry is kept (set reroute true to replace it). Dropping a leg from hike/walk clears its ascent/descent.',
    input: z.object({
      tripId: TripId, legId: z.string(), mode: LegModeSchema.optional(), label: z.string().optional(), note: z.string().optional(),
      distanceLabel: z.string().optional().describe('Manual text for the day\'s walking-distance badge, e.g. "10km"'), reroute: z.boolean().optional()
    }),
    run: async (a, ctx) => {
      const t = load(ctx, a.tripId)
      const f = findLeg(t, a.legId)
      if (!f) throw new Error(`No leg "${a.legId}".`)
      const { leg } = f
      if (a.label !== undefined) leg.label = a.label || undefined
      if (a.note !== undefined) leg.note = a.note || undefined
      if (a.distanceLabel !== undefined) leg.distanceLabel = a.distanceLabel || undefined
      let extra = ''
      if (a.mode && a.mode !== leg.mode) {
        const was = leg.mode
        leg.mode = a.mode
        const keep = ['imported', 'gpx', 'drawn'].includes(leg.path.source) && !a.reroute
        if (keep) {
          if (a.mode === 'hike' || a.mode === 'walk') await withElevation(leg)
          else { leg.ascentM = undefined; leg.descentM = undefined; leg.durationS = undefined }
          extra = ` (${was} → ${a.mode}, geometry kept)`
        } else {
          const w = await applyRoute(leg, findPlace(t, leg.fromPlaceId)!, findPlace(t, leg.toPlaceId)!, ctx)
          extra = ` (${was} → ${a.mode}, re-routed${w ? `; ${w}` : ''})`
        }
      } else if (a.reroute) {
        const w = await applyRoute(leg, findPlace(t, leg.fromPlaceId)!, findPlace(t, leg.toPlaceId)!, ctx)
        extra = ` (re-routed${w ? `; ${w}` : ''})`
      }
      saveTrip(ctx.db, t)
      return `Updated leg ${leg.id}${extra}.`
    }
  }),

  tool({
    name: 'reroute_leg',
    description: 'Recompute a leg\'s path with the routers, replacing whatever geometry it had.',
    input: z.object({ tripId: TripId, legId: z.string() }),
    run: async (a, ctx) => {
      const t = load(ctx, a.tripId)
      const f = findLeg(t, a.legId)
      if (!f) throw new Error(`No leg "${a.legId}".`)
      const w = await applyRoute(f.leg, findPlace(t, f.leg.fromPlaceId)!, findPlace(t, f.leg.toPlaceId)!, ctx)
      saveTrip(ctx.db, t)
      return `Leg ${f.leg.id}: ${formatDistance(f.leg.distanceM)}, path ${f.leg.path.source}${f.leg.path.provider ? '/' + f.leg.path.provider : ''}.${w ? ` ${w}` : ''}`
    }
  }),

  tool({
    name: 'search_places',
    description: `Search OpenStreetMap places by name in English or Japanese (or any language). Each result has an English name, the local-language name (nameLocal), coordinates, a guessed kind and an osmRef. Use it to find the Japanese name and exact coordinates for a place. Pass types (${TYPE_IDS}) to look only for those, for example types ["bus"] with lng and lat to find a bus stop named "Motosu" within 60 km of that point.`,
    input: z.object({
      query: z.string().min(2), lng: Lng.optional(), lat: Lat.optional().describe('Optional point to prefer nearby results; required with types'),
      types: z.array(z.string().refine(isCategory, 'unknown place type')).optional().describe(`Place type ids: ${TYPE_IDS}`)
    }),
    run: async (a, ctx) => {
      if (a.types?.length) {
        if (a.lng === undefined || a.lat === undefined) throw new Error('Searching by type needs lng and lat.')
        return searchByType(ctx.settings().overpassUrl, a.query, [a.lng, a.lat], a.types)
      }
      return searchPlaces(ctx.settings().photonUrl, a.query, a.lng !== undefined && a.lat !== undefined ? [a.lng, a.lat] : undefined)
    }
  }),

  tool({
    name: 'nearby_places',
    description: `Find places of the given types around a point, nearest first (train and tram stations, bus stops, ports and ferry terminals, cable cars, airports, taxi stands, rentals, trailheads, hotels, restaurants, viewpoints, onsen, shrines, attractions, shops, ATMs, pharmacies, toilets, tourist information). Results carry the English name, the local name, kind, distance and osmRef; add one to a day with add_place. Types: ${TYPE_IDS}.`,
    input: z.object({
      lng: Lng, lat: Lat, radiusM: z.number().min(100).max(20000).default(2000),
      types: z.array(z.string().refine(isCategory, 'unknown place type')).min(1)
    }),
    run: async (a, ctx) => nearby(ctx.settings().overpassUrl, [a.lng, a.lat], a.radiusM, a.types)
  }),

  tool({
    name: 'export_trip',
    description: 'Export a trip as a standalone static website folder and zip. If the trip has a password the site asks for it before showing the plan (a simple gate, nothing is encrypted). Returns the folder and zip paths.',
    input: z.object({ tripId: TripId, zip: z.boolean().default(true) }),
    run: async (a, ctx) => {
      const t = load(ctx, a.tripId)
      return exportTrip({ trip: t, viewerDist: ctx.viewerDist, photosDir: ctx.photosDir, outDir: ctx.exportsDir, zip: a.zip })
    }
  })
]

export const toolsByName = new Map(tools.map((t) => [t.name, t]))
