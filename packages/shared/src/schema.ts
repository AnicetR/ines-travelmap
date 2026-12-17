import { z } from 'zod'

export const IdSchema = z.string().min(1)
export const LngLatSchema = z.tuple([z.number(), z.number()])
export const CoordSchema = z.union([
  z.tuple([z.number(), z.number()]),
  z.tuple([z.number(), z.number(), z.number()])
])

export const PLACE_KINDS = [
  'lodging', 'restaurant', 'cafe', 'viewpoint', 'checkpoint',
  'station', 'activity', 'onsen', 'shrine', 'shop', 'custom',
  'ryokan', 'busstop', 'port', 'airport', 'cablecar', 'taxi', 'rental', 'trailhead', 'atm', 'medical', 'toilets', 'info'
] as const
export const PlaceKindSchema = z.enum(PLACE_KINDS)

export const LEG_MODES = [
  'hike', 'walk', 'bike', 'car', 'taxi', 'train', 'bus', 'ferry', 'cablecar', 'flight'
] as const
export const LegModeSchema = z.enum(LEG_MODES)

export const PlaceSchema = z.object({
  id: IdSchema,
  kind: PlaceKindSchema,
  name: z.string(),
  /** Name in the local language (e.g. Japanese), shown beside the main name. */
  nameLocal: z.string().optional(),
  coord: LngLatSchema,
  address: z.string().optional(),
  /** Keep the address in the editor but leave it off the customer's site (it is removed from the exported trip.json, not just hidden). */
  hideAddress: z.boolean().optional(),
  description: z.string().optional(),
  highlight: z.string().optional(),
  photoIds: z.array(IdSchema).default([]),
  /**
   * An independent marker: a point of interest shown on its own (photo, description) that no leg starts or ends at.
   * Use it for the sights along a leg (A → B passing A1, A2, A3) so the leg stays one piece of data.
   */
  independent: z.boolean().optional(),
  website: z.string().optional(),
  phone: z.string().optional(),
  googleMapsUrl: z.string().optional(),
  osmRef: z.string().optional()
})

export const LegPathSchema = z.object({
  source: z.enum(['routed', 'gpx', 'drawn', 'straight', 'imported']),
  /** Which service produced a routed path (osrm, valhalla, geoapify, ors, overpass). */
  provider: z.string().optional(),
  coords: z.array(CoordSchema),
  inputHash: z.string()
})

export const LegSchema = z.object({
  id: IdSchema,
  mode: LegModeSchema,
  fromPlaceId: IdSchema,
  toPlaceId: IdSchema,
  via: z.array(LngLatSchema).default([]),
  label: z.string().optional(),
  note: z.string().optional(),
  path: LegPathSchema,
  distanceM: z.number(),
  durationS: z.number().optional(),
  ascentM: z.number().optional(),
  descentM: z.number().optional(),
  distanceLabel: z.string().optional()
})

export const DayItemSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('place'), place: PlaceSchema }),
  z.object({ type: z.literal('leg'), leg: LegSchema })
])

export const DaySchema = z.object({
  id: IdSchema,
  title: z.string(),
  date: z.string().optional(),
  summary: z.string().default(''),
  coverPhotoId: IdSchema.optional(),
  items: z.array(DayItemSchema).default([])
})

/**
 * What the customer's website shows about each leg. All off by default: the figures are estimates,
 * so they are opt-in per trip. Hidden figures are also removed from the exported data.
 */
export const StatsDisplaySchema = z.object({
  distance: z.boolean().default(false),
  duration: z.boolean().default(false),
  elevation: z.boolean().default(false)
})

export const TripSchema = z.object({
  id: IdSchema,
  slug: z.string(),
  title: z.string(),
  intro: z.string().default(''),
  heroPhotoId: IdSchema.optional(),
  cta: z.object({ label: z.string(), url: z.string() }).optional(),
  days: z.array(DaySchema).default([]),
  password: z.string().optional(),
  showStats: StatsDisplaySchema.default({}),
  updatedAt: z.string()
})

export type ID = string
export type LngLat = z.infer<typeof LngLatSchema>
export type Coord = z.infer<typeof CoordSchema>
export type PlaceKind = z.infer<typeof PlaceKindSchema>
export type LegMode = z.infer<typeof LegModeSchema>
export type Place = z.infer<typeof PlaceSchema>
export type Leg = z.infer<typeof LegSchema>
export type DayItem = z.infer<typeof DayItemSchema>
export type Day = z.infer<typeof DaySchema>
export type Trip = z.infer<typeof TripSchema>
export type StatsDisplay = z.infer<typeof StatsDisplaySchema>

/** Photo ids resolve to a relative url; the exporter writes files with this naming. */
export type PhotoResolver = (id: string) => string
