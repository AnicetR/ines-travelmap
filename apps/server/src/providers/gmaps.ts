import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { kindFromCategory, parseGoogleMapsUrl, type LngLat, type PlaceKind } from '@tms/shared'

/**
 * Internal tool: reads a place off a Google Maps link by rendering the page in a headless Chrome and
 * picking the details out of the page. Google offers no key-less API for this and the plain HTML is an
 * empty shell, so there is no lighter way. It is not part of the exported site and never runs there.
 */
export interface MapsPlace {
  name?: string
  /** Name in the local language (Google shows it under the title, e.g. 筑前大分駅). */
  nameLocal?: string
  category?: string
  kind: PlaceKind
  address?: string
  phone?: string
  website?: string
  rating?: number
  /** The place's pin from the link, when the link carries one. */
  coord?: LngLat
  /** Hero photo, resized to something worth keeping. */
  photoUrl?: string
  /** The link that was read, in its full form (short links resolved). */
  url: string
}

const decode = (s: string) =>
  s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
const text = (html: string) => decode(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim()
const clean = (s: string | null | undefined) => (s ? s.replace(/[‎‏-]/g, '').replace(/\s+/g, ' ').trim() || undefined : undefined)

/** Rendered DOM of a Maps place page → fields. Anchored on roles and labels, not on Google's obfuscated class names. */
export function parseMapsDom(html: string): Omit<MapsPlace, 'kind' | 'url' | 'coord'> {
  const out: Omit<MapsPlace, 'kind' | 'url' | 'coord'> = {}

  const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)
  out.name = clean(h1 && text(h1[1]))
  // The h2 lines under the title: local-language name ("筑前大分駅"), stop id, …
  if (h1) {
    const after = html.slice(h1.index + h1[0].length, h1.index + h1[0].length + 3000)
    for (const m of after.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)) {
      const t = clean(text(m[1]))
      if (t && t !== out.name && /[^\u0000-ɏ\s]/.test(t)) { out.nameLocal = t; break }
    }
  }

  const category = /<button\b[^>]*jsaction="[^"]*\.category[^"]*"[^>]*>([\s\S]*?)<\/button>/i.exec(html)
  out.category = clean(category && text(category[1]))

  const label = (prefix: RegExp) => {
    const m = new RegExp(`aria-label="(${prefix.source})([^"]*)"`, 'i').exec(html)
    return m ? clean(decode(m[m.length - 1])) : undefined
  }
  out.address = label(/Address:\s*/)
  out.phone = label(/Phone:\s*/)
  const site = /<a\b[^>]*data-item-id="authority"[^>]*>/i.exec(html)?.[0]
  const href = site && /href="([^"]+)"/i.exec(site)?.[1]
  out.website = href ? decode(href) : undefined

  const stars = /aria-label="(\d(?:[.,]\d)?) stars?/i.exec(html)?.[1]
  if (stars) out.rating = Number(stars.replace(',', '.'))

  // The hero photo sits in the "Photo of <name>" button.
  const photo = /<button\b[^>]*aria-label="Photo of [^"]*"[^>]*>[\s\S]*?<img\b[^>]*src="(https:\/\/lh\d\.googleusercontent\.com\/[^"]+)"/i.exec(html)?.[1]
  if (photo) out.photoUrl = decode(photo).replace(/=[wsh]\d[\w-]*$/, '=w1600')

  return out
}

const CHROME_PATHS: Record<string, string[]> = {
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'
  ],
  win32: [
    ...['PROGRAMFILES', 'PROGRAMFILES(X86)', 'LOCALAPPDATA'].flatMap((v) => process.env[v] ? [
      join(process.env[v]!, 'Google/Chrome/Application/chrome.exe'),
      join(process.env[v]!, 'Microsoft/Edge/Application/msedge.exe')
    ] : [])
  ],
  linux: ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/microsoft-edge']
}

/** A Chromium-based browser on this computer: TMS_CHROME if set, else Chrome, Edge, Chromium or Brave in their usual place. */
export function findChrome(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const forced = env.TMS_CHROME
  if (forced) return existsSync(forced) ? forced : undefined
  return (CHROME_PATHS[process.platform] ?? []).find((p) => existsSync(p))
}

export type Render = (url: string) => Promise<string>

/** Loads the page in a throw-away headless Chrome profile and returns the DOM once the page has settled. */
export function chromeRender(chrome: string, timeoutMs = 60_000): Render {
  return (url) => new Promise((resolve, reject) => {
    const profile = mkdtempSync(join(tmpdir(), 'tms-chrome-'))
    const done = () => { try { rmSync(profile, { recursive: true, force: true, maxRetries: 3 }) } catch { /* leftover temp dir */ } }
    execFile(chrome, [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
      '--lang=en-US', '--window-size=1280,900', `--user-data-dir=${profile}`,
      '--virtual-time-budget=15000', '--dump-dom', url
    ], { timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024, killSignal: 'SIGKILL' }, (err, stdout) => {
      done()
      if (err && !stdout) reject(new Error(`Chrome could not load the page (${(err as Error).message.split('\n')[0]})`))
      else resolve(stdout)
    })
  })
}

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'

/** Follows a maps.app.goo.gl short link to the long Google Maps URL. */
export async function resolveShortLink(url: string, doFetch: typeof fetch = fetch): Promise<string> {
  const r = await doFetch(url, { redirect: 'follow', headers: { 'User-Agent': UA, 'Accept-Language': 'en' }, signal: AbortSignal.timeout(20_000) })
  await r.body?.cancel().catch(() => undefined)
  return r.url
}

export interface ImportDeps { render: Render; fetch?: typeof fetch }

export async function importFromGoogleMaps(input: string, deps: ImportDeps): Promise<MapsPlace> {
  let parsed = parseGoogleMapsUrl(input)
  if (!parsed) throw new Error('That is not a Google Maps link. Open the place on Google Maps and copy the link from the address bar (or its Share button).')
  let url = input.trim()
  if (parsed.short) {
    // Resolving first gives the exact pin. If Google answers this plain request with something else (a consent page, a block),
    // let Chrome follow the short link itself: the details come from the page, only the pin is missing.
    const resolved = await resolveShortLink(url, deps.fetch).catch(() => undefined)
    const long = resolved ? parseGoogleMapsUrl(resolved) : undefined
    if (long && !long.short) { url = resolved!; parsed = long }
  }

  // English UI so the labels we read are stable; the local-language name is shown by Google under the title.
  const u = new URL(url)
  u.searchParams.delete('entry'); u.searchParams.delete('g_ep')
  const shareable = u.toString() // what we keep on the place: the link without Google's tracking parameters
  u.searchParams.set('hl', 'en')
  const dom = await deps.render(u.toString())
  const found = parseMapsDom(dom)

  if (!found.name) {
    if (/consent\.google|Before you continue/i.test(dom)) throw new Error('Google asked for cookie consent instead of showing the place. Open Google Maps once in Chrome and accept, then try again.')
    throw new Error('Google Maps did not show a place for that link. Select the place (not just the map) before copying the link.')
  }
  return { ...found, kind: kindFromCategory(found.category), coord: parsed.exact ? parsed.coord : undefined, url: shareable }
}

/** Downloads the hero photo. Returns undefined when Google refuses it; the rest of the import still stands. */
export async function fetchPhoto(photoUrl: string, doFetch: typeof fetch = fetch): Promise<Buffer | undefined> {
  try {
    if (!/^https:\/\/lh\d\.googleusercontent\.com\//.test(photoUrl)) return undefined
    const r = await doFetch(photoUrl, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(30_000) })
    if (!r.ok || !(r.headers.get('content-type') ?? '').startsWith('image/')) return undefined
    return Buffer.from(await r.arrayBuffer())
  } catch { return undefined }
}
