import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildSampleTrip } from '@tms/shared'
import { openDb, settingGet } from '../src/db'
import { PublishInput, publishStatus, publishTrip } from '../src/publish'
import { assetHash, projectNameFor } from '../src/providers/cloudflare'
import { SettingsSchema, type Settings } from '../src/settings'

let dir: string
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'tms-pub-'))
  mkdirSync(join(dir, 'viewer', 'assets'), { recursive: true })
  writeFileSync(join(dir, 'viewer', 'index.html'), '<title>Trip</title>')
  writeFileSync(join(dir, 'viewer', 'assets', 'app.js'), 'console.log(1)')
  mkdirSync(join(dir, 'photos'), { recursive: true })
})
afterAll(() => rmSync(dir, { recursive: true, force: true }))

/** A small in-memory Cloudflare: just the endpoints Direct Upload, domains and DNS use. */
function fakeCloudflare(opts: { dns?: { type: string; content: string }[]; stored?: Set<string>; noDns?: boolean } = {}) {
  const calls: { method: string; path: string; body?: any }[] = []
  const stored = opts.stored ?? new Set<string>()
  const projects = new Map<string, any>()
  const domains = new Set<string>()
  const dnsCreated: any[] = []
  const ok = (result: unknown) => new Response(JSON.stringify({ success: true, errors: [], result }))
  const fail = (status: number, message: string) => new Response(JSON.stringify({ success: false, errors: [{ message }], result: null }), { status })
  const f = (async (url: string, init: RequestInit = {}) => {
    const path = url.replace('https://api.cloudflare.com/client/v4', '')
    const method = init.method ?? 'GET'
    const h = init.headers as Record<string, string>
    // a Global API Key is sent as key + email, like Cloudflare expects
    const auth = h['X-Auth-Key'] === 'a'.repeat(37) && h['X-Auth-Email'] === 'me@example.com' ? 'Bearer tok' : h.Authorization
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : init.body
    calls.push({ method, path, body })
    let m: RegExpMatchArray | null
    if (path.startsWith('/pages/assets/')) {
      if (auth !== 'Bearer jwt-1') return fail(401, 'bad jwt')
      if (path.endsWith('check-missing')) return ok((body.hashes as string[]).filter((h) => !stored.has(h)))
      if (path.endsWith('/upload')) { for (const e of body) stored.add(e.key); return ok(null) }
      return ok(null)
    }
    if (auth !== 'Bearer tok') return fail(403, 'bad token')
    if (path.startsWith('/accounts?')) return ok([{ id: 'acc1', name: 'Me' }])
    if (path.startsWith('/zones?')) return ok([{ id: 'z1', name: 'example.com' }])
    if (path.startsWith('/zones/z1/dns_records') && opts.noDns) return fail(403, 'Authentication error')
    if (path === '/zones/z1/dns_records?per_page=1') return ok([])
    if ((m = path.match(/^\/zones\/z1\/dns_records\?name=(.+)$/))) return ok(opts.dns ?? [])
    if (path === '/zones/z1/dns_records') { dnsCreated.push(body); return ok(body) }
    if ((m = path.match(/^\/accounts\/acc1\/pages\/projects\/([^/]+)$/))) {
      const p = projects.get(m[1]); return p ? ok(p) : fail(404, 'Project not found')
    }
    if (path === '/accounts/acc1/pages/projects') { const p = { name: body.name, subdomain: `${body.name}.pages.dev` }; projects.set(body.name, p); return ok(p) }
    if (path.endsWith('/upload-token')) return ok({ jwt: 'jwt-1' })
    if (path.endsWith('/deployments')) return ok({ id: 'dep1', url: 'https://dep1.x.pages.dev' })
    if ((m = path.match(/\/domains\/(.+)$/))) return domains.has(m[1]) ? ok({ name: m[1], status: 'active' }) : fail(404, 'not found')
    if (path.endsWith('/domains')) { domains.add(body.name); return ok({ name: body.name, status: 'pending' }) }
    return fail(500, `unexpected ${method} ${path}`)
  }) as unknown as typeof fetch
  return { f, calls, stored, dnsCreated }
}

const settings = (): Settings => SettingsSchema.parse({ cloudflareToken: 'tok' })
const trip = { ...buildSampleTrip(), slug: 'pub' }
const input = { zoneId: 'z1', domain: 'example.com', subdomain: 'kyoto' }
const run = (cf: ReturnType<typeof fakeCloudflare>, db = openDb(join(dir, 'data-' + Math.random()))) =>
  publishTrip({
    db, trip, settings: settings(), input, fetch: cf.f,
    viewerDist: join(dir, 'viewer'), photosDir: join(dir, 'photos'), outDir: join(dir, 'out'), iterations: 1000
  })

describe('publish to Cloudflare Pages', () => {
  it('hashes like Wrangler: 32 hex characters, extension counts, path does not', () => {
    const a = assetHash(new TextEncoder().encode('hello'), 'a.html')
    expect(a).toMatch(/^[0-9a-f]{32}$/)
    expect(assetHash(new TextEncoder().encode('hello'), 'dir/b.html')).toBe(a)
    expect(assetHash(new TextEncoder().encode('hello'), 'a.css')).not.toBe(a)
  })

  it('names projects safely', () => {
    expect(projectNameFor('Kyoto-2027.example.com')).toBe('tms-kyoto-2027-example-com')
    expect(projectNameFor('a.' + 'b'.repeat(80) + '.com').length).toBeLessThanOrEqual(58)
    expect(PublishInput.safeParse({ ...input, subdomain: 'Bad Name' }).success).toBe(false)
    expect(PublishInput.safeParse({ ...input, subdomain: 'trip-1' }).success).toBe(true)
  })

  it('uploads the export, attaches the subdomain and creates the CNAME, in that order', async () => {
    const cf = fakeCloudflare()
    const db = openDb(join(dir, 'data-order'))
    const r = await run(cf, db)
    expect(r).toMatchObject({ url: 'https://kyoto.example.com', project: 'tms-kyoto-example-com', dns: 'created', encrypted: false })
    const order = cf.calls.map((c) => `${c.method} ${c.path.replace(/\?.*/, '')}`)
    const at = (needle: string) => order.findIndex((o) => o.includes(needle))
    expect(at('/deployments')).toBeGreaterThan(at('/pages/assets/upload'))
    expect(at('/domains')).toBeGreaterThan(at('/deployments'))
    expect(at('GET /zones/z1/dns_records')).toBeLessThan(at('/pages/assets/upload')) // permission check comes first
    expect(at('POST /zones/z1/dns_records')).toBeGreaterThan(at('/domains'))
    const manifest = JSON.parse(((cf.calls.find((c) => c.path.endsWith('/deployments'))!.body as FormData).get('manifest')) as string)
    expect(Object.keys(manifest).sort()).toEqual(['/assets/app.js', '/index.html', '/trip.json'])
    expect(cf.dnsCreated).toEqual([{ type: 'CNAME', name: 'kyoto.example.com', content: 'tms-kyoto-example-com.pages.dev', proxied: true, ttl: 1 }])
    expect(JSON.parse(settingGet(db, 'publish:' + buildSampleTrip().id)!)).toMatchObject({ url: 'https://kyoto.example.com' })
    expect((await publishStatus({ db, tripId: buildSampleTrip().id, settings: settings(), fetch: cf.f }))?.domain?.status).toBe('active')
  })

  it('only uploads files Cloudflare does not have yet', async () => {
    const cf = fakeCloudflare()
    const first = await run(cf)
    const second = await run(cf)
    expect(first.uploaded).toBe(first.files)
    expect(second.uploaded).toBe(0)
  })

  it('refuses to overwrite an existing DNS record and publishes nothing after the upload step', async () => {
    const cf = fakeCloudflare({ dns: [{ type: 'A', content: '203.0.113.7' }] })
    await expect(run(cf)).rejects.toThrow(/already has a A record/)
    expect(cf.dnsCreated).toEqual([])
  })

  it('accepts a CNAME that already points at the project', async () => {
    const cf = fakeCloudflare({ dns: [{ type: 'CNAME', content: 'tms-kyoto-example-com.pages.dev' }] })
    expect((await run(cf)).dns).toBe('exists')
  })

  it('rejects a domain the account does not have, before changing anything', async () => {
    const cf = fakeCloudflare()
    await expect(publishTrip({
      db: openDb(join(dir, 'data-x')), trip: buildSampleTrip(), settings: settings(), input: { ...input, domain: 'other.org' }, fetch: cf.f,
      viewerDist: join(dir, 'viewer'), photosDir: join(dir, 'photos'), outDir: join(dir, 'out')
    })).rejects.toThrow(/not an active domain/)
    expect(cf.calls.some((c) => c.method === 'POST')).toBe(false)
  })

  it('accepts a Global API Key with the account email, and asks for the email when it is missing', async () => {
    const cf = fakeCloudflare()
    const key = 'a'.repeat(37)
    const r = await publishTrip({
      db: openDb(join(dir, 'data-g')), trip, settings: SettingsSchema.parse({ cloudflareToken: key, cloudflareEmail: 'me@example.com' }), input, fetch: cf.f,
      viewerDist: join(dir, 'viewer'), photosDir: join(dir, 'photos'), outDir: join(dir, 'out'), iterations: 1000
    })
    expect(r.url).toBe('https://kyoto.example.com')
    await expect(publishTrip({
      db: openDb(join(dir, 'data-h')), trip, settings: SettingsSchema.parse({ cloudflareToken: key }), input, fetch: cf.f,
      viewerDist: join(dir, 'viewer'), photosDir: join(dir, 'photos'), outDir: join(dir, 'out')
    })).rejects.toThrow(/Global API Key.*email/)
  })

  it('names the step that failed', async () => {
    const cf = fakeCloudflare()
    await expect(publishTrip({
      db: openDb(join(dir, 'data-i')), trip, settings: SettingsSchema.parse({ cloudflareToken: 'wrong' }), input, fetch: cf.f,
      viewerDist: join(dir, 'viewer'), photosDir: join(dir, 'photos'), outDir: join(dir, 'out')
    })).rejects.toThrow(/Finding your Cloudflare account failed\. Cloudflare 403/)
  })

  it('stops before uploading when the token cannot touch the zone\'s DNS', async () => {
    const cf = fakeCloudflare({ noDns: true })
    await expect(run(cf)).rejects.toThrow(/Checking DNS access failed\..*Zone · DNS · Edit.*Nothing was uploaded/)
    expect(cf.calls.some((c) => c.method === 'POST')).toBe(false)
  })

  it('explains a missing token', async () => {
    await expect(publishTrip({
      db: openDb(join(dir, 'data-y')), trip: buildSampleTrip(), settings: SettingsSchema.parse({}), input,
      viewerDist: join(dir, 'viewer'), photosDir: join(dir, 'photos'), outDir: join(dir, 'out')
    })).rejects.toThrow(/Settings/)
  })
})
