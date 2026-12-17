import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { createApp, openDb } from '../src/index'
import { findChrome, importFromGoogleMaps, parseMapsDom } from '../src/providers/gmaps'

const SAMPLE = 'https://www.google.com/maps/place/Chikuzen-Daibu+Station/@33.5743622,130.6245297,13z/data=!4m6!3m5!1s0x3541820f4b53198f:0xef85beca08e38dfe!8m2!3d33.590144!4d130.6295629!16s%2Fm%2F0ds38rs?entry=ttu&g_ep=EgoyMDI2MTIxNS4wIKXMDSoASAFQAw%3D%3D'
/** An excerpt of what headless Chrome returned for SAMPLE (title block, hero photo, address row). */
const STATION_DOM = readFileSync(join(__dirname, 'fixtures/gmaps-station.html'), 'utf8')
/** Hand-written after the same markup: a place with a phone and a website. */
const HOTEL_DOM = `<h1 class="x">Hotel Sakura &amp; Spa</h1><h2><span>ホテルさくら</span></h2><h2><span>4.2</span></h2>
<button jsaction="pane.abc.category">Ryokan</button><span role="img" aria-label="4.2 stars ">
<button aria-label="Address: 1-2-3 Yumoto, Hakone, Kanagawa 250-0311 " data-item-id="address"></button>
<a data-item-id="authority" href="https://sakura.example.jp/?a=1&amp;b=2" aria-label="Website: sakura.example.jp"></a>
<button aria-label="Phone: 0460-12-3456 " data-item-id="phone:tel:0460123456"></button>`

describe('Google Maps page reader', () => {
  it('reads the station page', () => {
    expect(parseMapsDom(STATION_DOM)).toMatchObject({
      name: 'Chikuzen-Daibu Station', nameLocal: '筑前大分駅', category: 'Train station', address: 'Daibu, Iizuka, Fukuoka 820-0712', rating: 3.5
    })
    // the hero photo is requested at a size worth keeping, not the 408 px thumbnail
    expect(parseMapsDom(STATION_DOM).photoUrl).toMatch(/^https:\/\/lh3\.googleusercontent\.com\/grass-cs\/.+=w1600$/)
  })

  it('reads phone, website and entities', () => {
    expect(parseMapsDom(HOTEL_DOM)).toMatchObject({
      name: 'Hotel Sakura & Spa', nameLocal: 'ホテルさくら', category: 'Ryokan', phone: '0460-12-3456', website: 'https://sakura.example.jp/?a=1&b=2', rating: 4.2,
      address: '1-2-3 Yumoto, Hakone, Kanagawa 250-0311'
    })
  })

  it('imports from the sample link: asks for the English page, keeps the exact pin, picks the kind', async () => {
    let asked = ''
    const p = await importFromGoogleMaps(SAMPLE, { render: async (u) => { asked = u; return STATION_DOM } })
    expect(new URL(asked).searchParams.get('hl')).toBe('en')
    expect(asked).not.toContain('g_ep')
    expect(p).toMatchObject({ name: 'Chikuzen-Daibu Station', kind: 'station', coord: [130.6295629, 33.590144] })
    // the stored link keeps the pin but not the tracking parameters
    expect(p.url).toContain('!3d33.590144!4d130.6295629')
    expect(p.url).not.toMatch(/g_ep|entry=|hl=/)
  })

  it('says what went wrong', async () => {
    await expect(importFromGoogleMaps('https://example.com', { render: async () => '' })).rejects.toThrow(/not a Google Maps link/)
    await expect(importFromGoogleMaps(SAMPLE, { render: async () => '<body>nothing</body>' })).rejects.toThrow(/did not show a place/)
    await expect(importFromGoogleMaps(SAMPLE, { render: async () => '<form action="https://consent.google.com/s">Before you continue</form>' })).rejects.toThrow(/consent/)
  })

  it('follows a short link before reading it', async () => {
    const fake = (async () => ({ url: SAMPLE, body: null })) as unknown as typeof fetch
    const p = await importFromGoogleMaps('https://maps.app.goo.gl/abc123', { render: async () => STATION_DOM, fetch: fake })
    expect(p.name).toBe('Chikuzen-Daibu Station')
  })

  it('lets Chrome follow a short link when it cannot be resolved here (consent page, blocked)', async () => {
    const consent = (async () => ({ url: 'https://consent.google.com/m?continue=x', body: null })) as unknown as typeof fetch
    let asked = ''
    const p = await importFromGoogleMaps('https://maps.app.goo.gl/abc123', { render: async (u) => { asked = u; return STATION_DOM }, fetch: consent })
    expect(asked).toContain('maps.app.goo.gl/abc123')
    expect(p).toMatchObject({ name: 'Chikuzen-Daibu Station', coord: undefined })
    const down = (async () => { throw new Error('offline') }) as unknown as typeof fetch
    expect((await importFromGoogleMaps('https://maps.app.goo.gl/abc123', { render: async () => STATION_DOM, fetch: down })).name).toBe('Chikuzen-Daibu Station')
  })

  it('only trusts TMS_CHROME when it exists', () => {
    expect(findChrome({ TMS_CHROME: '/nope/chrome' })).toBeUndefined()
    expect(findChrome({ TMS_CHROME: process.execPath })).toBe(process.execPath)
  })
})

describe('POST /api/gmaps/import', () => {
  let dir: string
  beforeAll(() => { dir = mkdtempSync(join(tmpdir(), 'tms-gm-')) })
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  const makeApp = (render: (u: string) => Promise<string>) => {
    const viewer = join(dir, 'viewer')
    mkdirSync(viewer, { recursive: true })
    writeFileSync(join(viewer, 'index.html'), '<title>Trip</title>')
    return createApp({ db: openDb(join(dir, 'data')), dataDir: join(dir, 'data'), token: 't', secrets: { encrypt: (s) => s, decrypt: (s) => s }, viewerDist: viewer, mapsRender: render })
  }
  const post = (app: ReturnType<typeof makeApp>, url: string) =>
    app.request('/api/gmaps/import', { method: 'POST', headers: { 'x-tms-token': 't', 'content-type': 'application/json' }, body: JSON.stringify({ url }) })

  it('returns the place and stores the photo through the normal photo pipeline', async () => {
    const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#38a' } }).png().toBuffer()
    const realFetch = globalThis.fetch
    globalThis.fetch = (async () => new Response(png, { headers: { 'content-type': 'image/png' } })) as typeof fetch
    try {
      const app = makeApp(async () => STATION_DOM)
      const r = await post(app, SAMPLE)
      expect(r.status).toBe(200)
      const body = await r.json() as any
      expect(body.ok).toBe(true)
      expect(body.place).toMatchObject({ name: 'Chikuzen-Daibu Station', nameLocal: '筑前大分駅', kind: 'station', address: 'Daibu, Iizuka, Fukuoka 820-0712' })
      expect(body.place.photoUrl).toBeUndefined()
      expect(existsSync(join(dir, 'data', 'photos', `${body.place.photoId}.webp`))).toBe(true)
    } finally { globalThis.fetch = realFetch }
  })

  it('needs the token and answers a bad link with a message', async () => {
    const app = makeApp(async () => '')
    expect((await app.request('/api/gmaps/import', { method: 'POST', body: '{}' })).status).toBe(401)
    const r = await post(app, 'https://example.com/x')
    expect(r.status).toBe(400)
    expect(((await r.json()) as any).error).toMatch(/Google Maps link/)
  })
})
