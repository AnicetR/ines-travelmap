import { getJson } from '../http'

/** Public mirrors tried in order if the configured server is busy or down. */
export const OVERPASS_MIRRORS = [
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter'
]

async function once<T>(url: string, query: string): Promise<T> {
  const body = new URLSearchParams({ data: query })
  return getJson<T>(url, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }, 40000)
}

export async function overpass<T = any>(url: string, query: string): Promise<T> {
  const errors: string[] = []
  const tried = new Set<string>()
  for (const u of [url, ...OVERPASS_MIRRORS]) {
    if (tried.has(u)) continue
    tried.add(u)
    try { return await once<T>(u, query) } catch (e) { errors.push((e as Error).message) }
  }
  throw new Error(`Overpass is busy (${errors.join('; ')})`)
}
