const UA = 'TripMapStudio/0.1 (desktop trip map editor)'

/** Public servers tried in order after the configured one, if it fails. */
export const OVERPASS_MIRRORS = [
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter'
]

/** Accepts a server base ("…/api/", "…/api") as well as the full endpoint; Overpass only answers on /interpreter. */
export function interpreterUrl(url: string): string {
  const u = new URL(url.trim())
  u.pathname = u.pathname.replace(/\/+$/, '')
  if (!u.pathname.endsWith('/interpreter')) u.pathname += '/interpreter'
  return u.toString()
}

/** Overpass reports query and runtime errors as an HTML page, sometimes with status 200. Pull out the readable part. */
export function overpassMessage(body: string): string {
  const text = body.replace(/<\/?(p|br|div|body|html|title)[^>]*>/gi, ' ').replace(/<[^>]*>/g, '').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()
  const m = /(Error:.*?)(?= Error:|$)/.exec(text) ?? /(runtime remark:.*|Query timed out.*|rate_limited.*)/i.exec(text)
  return (m?.[1] ?? text).slice(0, 160)
}

async function once<T>(url: string, query: string, timeoutMs: number): Promise<T> {
  const host = new URL(url).host
  const r = await fetch(url, {
    method: 'POST', body: new URLSearchParams({ data: query }),
    headers: { 'User-Agent': UA, Accept: '*/*', 'Content-Type': 'application/x-www-form-urlencoded' },
    signal: AbortSignal.timeout(timeoutMs)
  })
  const body = await r.text()
  if (!r.ok) throw new Error(`${host} responded ${r.status}${body.trimStart().startsWith('<') ? `: ${overpassMessage(body)}` : ''}`)
  try { return JSON.parse(body) as T } catch { throw new Error(`${host}: ${overpassMessage(body)}`) }
}

/** `timeoutMs` is per server: a slow one is given up on so the next can answer. */
export async function overpass<T = any>(url: string, query: string, timeoutMs = 40000): Promise<T> {
  const errors: string[] = []
  const tried = new Set<string>()
  for (const raw of [url, ...OVERPASS_MIRRORS]) {
    let u: string
    try { u = interpreterUrl(raw) } catch { errors.push(`invalid server address "${raw}"`); continue }
    if (tried.has(u)) continue
    tried.add(u)
    try { return await once<T>(u, query, timeoutMs) } catch (e) { errors.push((e as Error).message) }
  }
  throw new Error(`No Overpass server answered (${errors.join('; ')})`)
}
