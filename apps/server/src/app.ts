import { Hono, type MiddlewareHandler } from 'hono'
import { cors } from 'hono/cors'
import { zValidator } from '@hono/zod-validator'
import { z } from 'zod'
import { nanoid } from 'nanoid'
import sharp from 'sharp'
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, normalize } from 'node:path'
import {
  LegModeSchema, LngLatSchema, StatsDisplaySchema, TripSchema, forVisitors, makeAccess, parseGpx, ascentDescent, hikeDurationS, pathDistance,
  type Trip
} from '@tms/shared'
import { cacheGet, cacheSet, deleteTrip, getTrip, listTrips, saveTrip, type Db } from './db'
import { SettingsSchema, loadSettings, publicSettings, saveSettings, type SecretStore } from './settings'
import { searchPlaces } from './providers/photon'
import { chromeRender, fetchPhoto, findChrome, importFromGoogleMaps, type Render } from './providers/gmaps'
import { NEARBY_CATEGORIES, isCategory, nearby, searchByType } from './providers/nearby'
import { routeLeg } from './providers/router'
import { overpass } from './providers/overpass'
import { exportTrip } from './exporter'
import { MAX_ARCHIVE_BYTES, buildArchive, cloneWithNewIds, importArchive } from './archive'
import { PublishInput, cloudflareZones, getPublishRecord, publishStatus, publishTrip } from './publish'
import { zodToJsonSchema } from 'zod-to-json-schema'
import { outline, tools, toolsByName, type ToolCtx } from './tools'

export interface AppContext {
  db: Db
  dataDir: string
  token: string
  secrets: SecretStore
  viewerDist: string
  editorDist?: string
  /** Allowed browser origins for the editor (dev server). */
  corsOrigins?: string[]
  /** Renders a Google Maps page for the link importer; defaults to headless Chrome. Tests pass a stub. */
  mapsRender?: Render
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.map': 'application/json'
}

function serveFile(root: string, rel: string): Response | undefined {
  const full = normalize(join(root, rel))
  if (!full.startsWith(normalize(root)) || !existsSync(full) || !statSync(full).isFile()) return undefined
  return new Response(readFileSync(full), { headers: { 'Content-Type': MIME[extname(full)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' } })
}

/** /preview/<id>/k-<token>/<file> */
export const PREVIEW_PATH = /^\/preview\/([^/]+)\/k-([^/]+)(?=\/|$)/

const categoryKeys = Object.keys(NEARBY_CATEGORIES)

export function createApp(ctx: AppContext) {
  const photosDir = join(ctx.dataDir, 'photos')
  const exportsDir = join(ctx.dataDir, 'exports')
  mkdirSync(photosDir, { recursive: true })
  mkdirSync(exportsDir, { recursive: true })
  const settings = () => loadSettings(ctx.db, ctx.secrets)

  /** Same pipeline for every photo: upright, at most 2000 px, WebP. */
  const savePhoto = async (data: Buffer) => {
    const id = nanoid(16)
    await sharp(data)
      .rotate()
      .resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(join(photosDir, `${id}.webp`))
    return id
  }

  const cachedOverpass = async (q: string) => {
    const url = settings().overpassUrl
    const key = 'op:' + q
    const hit = cacheGet(ctx.db, key)
    if (hit) return hit as any
    const res = await overpass(url, q)
    cacheSet(ctx.db, key, res)
    return res
  }

  const toolCtx: ToolCtx = {
    db: ctx.db, settings, overpass: cachedOverpass, photosDir, exportsDir, viewerDist: ctx.viewerDist
  }

  const auth: MiddlewareHandler = async (c, next) => {
    // The preview is a page inside an iframe that may sit on another origin (the Vite editor on localhost,
    // the API on 127.0.0.1), where a SameSite cookie is not sent. Its address therefore carries the token
    // as a path segment (/preview/<id>/k-<token>/…), which relative asset URLs keep.
    const inPath = c.req.path.match(PREVIEW_PATH)
    const t = c.req.header('x-tms-token') ?? c.req.query('token') ?? (inPath ? decodeURIComponent(inPath[2]) : undefined)
    if (t !== ctx.token) return c.json({ error: 'unauthorized' }, 401)
    await next()
  }

  // Only data is behind the token. The built editor and its assets are static files and must load without it.
  const authed = new Hono()
    .use('/api/*', auth)
    .use('/preview/*', auth)
    .use('/photos/*', auth)

    // ---------- MCP tools (the stdio MCP server in apps/mcp forwards to these) ----------
    .get('/api/tools', (c) =>
      c.json(tools.map((t) => ({ name: t.name, description: t.description, inputSchema: zodToJsonSchema(t.input, { $refStrategy: 'none' }) }))))
    .post('/api/tools/:name', async (c) => {
      const t = toolsByName.get(c.req.param('name'))
      if (!t) return c.json({ error: `Unknown tool "${c.req.param('name')}"` }, 404)
      const parsed = t.input.safeParse(await c.req.json().catch(() => ({})))
      if (!parsed.success) return c.json({ error: parsed.error.issues.map((i) => `${i.path.join('.') || 'arguments'}: ${i.message}`).join('; ') }, 400)
      try {
        return c.json({ result: await t.run(parsed.data, toolCtx) })
      } catch (e) {
        return c.json({ error: (e as Error).message }, 400)
      }
    })

    // ---------- trips ----------
    .get('/api/trips', (c) => c.json(listTrips(ctx.db)))
    .post('/api/trips', zValidator('json', z.object({ title: z.string().min(1) })), (c) => {
      const { title } = c.req.valid('json')
      const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'trip'
      const trip: Trip = { id: nanoid(10), slug, title, intro: '', days: [], showStats: { distance: false, duration: false, elevation: false }, updatedAt: new Date().toISOString() }
      return c.json(saveTrip(ctx.db, trip))
    })
    .get('/api/trips/:id', (c) => {
      const t = getTrip(ctx.db, c.req.param('id'))
      return t ? c.json(t) : c.json({ error: 'not found' }, 404)
    })
    .put('/api/trips/:id', zValidator('json', TripSchema), (c) => {
      const t = c.req.valid('json')
      if (t.id !== c.req.param('id')) return c.json({ error: 'id mismatch' }, 400)
      // The editor sends the version it last saw; if the trip changed meanwhile (e.g. through the MCP tools), refuse to overwrite it.
      const base = c.req.header('x-base-updated-at')
      const current = getTrip(ctx.db, t.id)
      if (base && current && current.updatedAt !== base) return c.json({ error: 'trip changed elsewhere', updatedAt: current.updatedAt }, 409)
      return c.json({ ok: true as const, updatedAt: saveTrip(ctx.db, t).updatedAt })
    })
    .delete('/api/trips/:id', (c) => {
      deleteTrip(ctx.db, c.req.param('id'))
      return c.json({ ok: true as const })
    })
    .post('/api/trips/:id/duplicate', (c) => {
      const t = getTrip(ctx.db, c.req.param('id'))
      if (!t) return c.json({ error: 'not found' }, 404)
      const copy: Trip = { ...cloneWithNewIds(t), title: `${t.title} (copy)`, slug: `${t.slug}-copy` }
      return c.json(saveTrip(ctx.db, copy))
    })

    // ---------- move a trip to another computer: one zip with the editable trip and its photos ----------
    .get('/api/trips/:id/archive', (c) => {
      const t = getTrip(ctx.db, c.req.param('id'))
      if (!t) return c.json({ error: 'not found' }, 404)
      const { zip } = buildArchive(t, photosDir)
      const name = `${t.slug || 'trip'}.tripmap.zip`
      return new Response(Buffer.from(zip), { headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' } })
    })
    .post('/api/trips/import', async (c) => {
      const file = (await c.req.parseBody())['file']
      if (!(file instanceof File)) return c.json({ ok: false as const, error: 'No file received.' }, 400)
      if (file.size > MAX_ARCHIVE_BYTES) return c.json({ ok: false as const, error: 'That file is too large to be a trip archive.' }, 413)
      try {
        return c.json({ ok: true as const, ...importArchive(ctx.db, photosDir, new Uint8Array(await file.arrayBuffer())) })
      } catch (e) {
        return c.json({ ok: false as const, error: (e as Error).message }, 400)
      }
    })

    // ---------- photos ----------
    .post('/api/photos', async (c) => {
      const body = await c.req.parseBody()
      const file = body['file']
      if (!(file instanceof File)) return c.json({ error: 'no file' }, 400)
      return c.json({ id: await savePhoto(Buffer.from(await file.arrayBuffer())) })
    })
    .get('/photos/:file', (c) => {
      const f = c.req.param('file')
      if (!/^[\w-]+\.webp$/.test(f)) return c.notFound()
      return serveFile(photosDir, f) ?? c.notFound()
    })

    // ---------- import a place from a Google Maps link (internal tool: it reads the page in a headless Chrome) ----------
    .post('/api/gmaps/import', zValidator('json', z.object({ url: z.string().min(1).max(10_000) })), async (c) => {
      let render = ctx.mapsRender
      if (!render) {
        const chrome = findChrome()
        if (!chrome) return c.json({ ok: false as const, error: 'Importing from Google Maps needs Google Chrome (or Edge, Chromium, Brave) on this computer. Install one, or set TMS_CHROME to its path.' }, 400)
        render = chromeRender(chrome)
      }
      try {
        const place = await importFromGoogleMaps(c.req.valid('json').url, { render })
        let photoId: string | undefined
        const photo = place.photoUrl ? await fetchPhoto(place.photoUrl) : undefined
        if (photo) { try { photoId = await savePhoto(photo) } catch { /* not an image sharp can read: keep the text */ } }
        const { photoUrl, ...rest } = place
        return c.json({ ok: true as const, place: { ...rest, photoId } })
      } catch (e) {
        return c.json({ ok: false as const, error: (e as Error).message }, 400)
      }
    })

    // ---------- places ----------
    .get('/api/search', zValidator('query', z.object({
      q: z.string().min(2), lng: z.coerce.number().optional(), lat: z.coerce.number().optional(),
      types: z.string().optional().describe('Comma-separated place type ids (bus, train, ferry…): search only those, near lng/lat')
    })), async (c) => {
      const { q, lng, lat, types } = c.req.valid('query')
      const ids = (types ?? '').split(',').filter(isCategory)
      try {
        if (ids.length) {
          if (lng === undefined || lat === undefined) return c.json({ results: [], error: 'Searching by type needs a map position.' })
          const key = `typesearch:${q.toLowerCase()}:${lng.toFixed(2)},${lat.toFixed(2)}:${[...ids].sort().join('+')}`
          const hit = cacheGet(ctx.db, key, 3600_000)
          if (hit) return c.json({ results: hit as Awaited<ReturnType<typeof searchByType>> })
          const results = await searchByType(settings().overpassUrl, q, [lng, lat], ids)
          cacheSet(ctx.db, key, results)
          return c.json({ results })
        }
        return c.json({ results: await searchPlaces(settings().photonUrl, q, lng !== undefined && lat !== undefined ? [lng, lat] : undefined) })
      } catch (e) {
        return c.json({ results: [], error: (e as Error).message })
      }
    })
    .get('/api/nearby', zValidator('query', z.object({
      lng: z.coerce.number(), lat: z.coerce.number(), radius: z.coerce.number().min(100).max(20000).default(2000),
      categories: z.string().default('lodging,food,viewpoint')
    })), async (c) => {
      const q = c.req.valid('query')
      const cats = q.categories.split(',').filter(isCategory)
      if (!cats.length) return c.json({ results: [] })
      try {
        const key = `nearby:${q.lng.toFixed(3)},${q.lat.toFixed(3)}:${q.radius}:${cats.sort().join('+')}`
        const hit = cacheGet(ctx.db, key)
        if (hit) return c.json({ results: hit as Awaited<ReturnType<typeof nearby>> })
        const results = await nearby(settings().overpassUrl, [q.lng, q.lat], q.radius, cats)
        cacheSet(ctx.db, key, results)
        return c.json({ results })
      } catch (e) {
        return c.json({ results: [] as Awaited<ReturnType<typeof nearby>>, error: (e as Error).message })
      }
    })
    .get('/api/nearby/categories', (c) =>
      c.json(categoryKeys.map((k) => ({ key: k, label: NEARBY_CATEGORIES[k].label, kind: NEARBY_CATEGORIES[k].kind, group: NEARBY_CATEGORIES[k].group }))))

    // ---------- routing ----------
    .post('/api/route', zValidator('json', z.object({ mode: LegModeSchema, points: z.array(LngLatSchema).min(2) })), async (c) => {
      const { mode, points } = c.req.valid('json')
      return c.json(await routeLeg(mode, points, settings(), { overpass: cachedOverpass }))
    })
    .post('/api/gpx', zValidator('json', z.object({ xml: z.string() })), (c) => {
      const coords = parseGpx(c.req.valid('json').xml)
      if (coords.length < 2) return c.json({ error: 'No track points found in that GPX file.' }, 400)
      const { ascent, descent } = ascentDescent(coords)
      const distanceM = pathDistance(coords)
      return c.json({
        coords, distanceM, ascentM: ascent, descentM: descent, durationS: hikeDurationS(distanceM, ascent, descent)
      })
    })

    // ---------- settings ----------
    .get('/api/settings', (c) => c.json(publicSettings(settings())))
    .put('/api/settings', zValidator('json', SettingsSchema.partial()), (c) => {
      const patch = { ...c.req.valid('json') }
      // empty key strings from the form mean "keep"
      if (!patch.geoapifyKey) delete patch.geoapifyKey
      if (!patch.orsKey) delete patch.orsKey
      if (!patch.cloudflareToken) delete patch.cloudflareToken
      saveSettings(ctx.db, ctx.secrets, patch)
      return c.json(publicSettings(settings()))
    })

    // ---------- export ----------
    .post('/api/trips/:id/export', zValidator('json', z.object({ zip: z.boolean().default(true) }).default({})), async (c) => {
      const trip = getTrip(ctx.db, c.req.param('id'))
      if (!trip) return c.json({ error: 'not found' }, 404)
      try {
        const r = await exportTrip({ trip, viewerDist: ctx.viewerDist, photosDir, outDir: exportsDir, zip: c.req.valid('json').zip })
        return c.json({ ok: true as const, ...r })
      } catch (e) {
        return c.json({ ok: false as const, error: (e as Error).message }, 500)
      }
    })

    // ---------- publish to Cloudflare Pages ----------
    .get('/api/cloudflare/zones', async (c) => {
      try {
        return c.json({ ok: true as const, ...(await cloudflareZones(fetch, settings())) })
      } catch (e) {
        return c.json({ ok: false as const, error: (e as Error).message, zones: [] as { id: string; name: string }[] })
      }
    })
    .get('/api/trips/:id/publish', async (c) => {
      const id = c.req.param('id')
      if (!getTrip(ctx.db, id)) return c.json({ error: 'not found' }, 404)
      return c.json({ record: getPublishRecord(ctx.db, id) ?? null })
    })
    .get('/api/trips/:id/publish/status', async (c) => {
      try {
        const r = await publishStatus({ db: ctx.db, tripId: c.req.param('id'), settings: settings() })
        return c.json({ ok: true as const, record: r?.record ?? null, domain: r?.domain ?? null })
      } catch (e) {
        return c.json({ ok: false as const, error: (e as Error).message })
      }
    })
    .post('/api/trips/:id/publish', zValidator('json', PublishInput), async (c) => {
      const trip = getTrip(ctx.db, c.req.param('id'))
      if (!trip) return c.json({ error: 'not found' }, 404)
      try {
        const r = await publishTrip({ db: ctx.db, trip, settings: settings(), input: c.req.valid('json'), viewerDist: ctx.viewerDist, photosDir, outDir: exportsDir })
        return c.json({ ok: true as const, ...r })
      } catch (e) {
        return c.json({ ok: false as const, error: (e as Error).message }, 500)
      }
    })

    // ---------- preview: the real viewer with the current trip ----------
    .get('/preview/:id/*', async (c) => {
      const id = c.req.param('id')
      const rel = c.req.path.replace(PREVIEW_PATH, '').replace(`/preview/${id}`, '').replace(/^\//, '') || 'index.html'
      // Same files as the exported site: access.json exists only when the trip has a password.
      if (rel === 'trip.json' || rel === 'access.json') {
        const t = getTrip(ctx.db, id)
        if (!t) return c.notFound()
        const { password, ...rest } = forVisitors(t)
        if (rel === 'access.json') return password ? c.json(makeAccess(password)) : c.notFound()
        return c.json(rest)
      }
      if (rel.startsWith('photos/')) return serveFile(photosDir, rel.slice(7)) ?? c.notFound()
      return serveFile(ctx.viewerDist, rel) ?? c.notFound()
    })

  const app = new Hono()
  app.use('*', cors({
    origin: (o) => (ctx.corsOrigins ?? []).includes(o) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(o) ? o : '',
    allowHeaders: ['x-tms-token', 'content-type', 'x-base-updated-at']
  }))
  app.get('/health', (c) => c.json({ ok: true }))
  const routes = app.route('/', authed)
  // built editor (production), no auth needed for static assets
  if (ctx.editorDist) {
    app.get('*', (c) => {
      const rel = c.req.path.replace(/^\//, '') || 'index.html'
      return serveFile(ctx.editorDist!, rel) ?? serveFile(ctx.editorDist!, 'index.html') ?? c.notFound()
    })
  }
  return routes
}

void outline
export type AppType = ReturnType<typeof createApp>
