import { getJson } from '../http'

export async function overpass<T = any>(url: string, query: string): Promise<T> {
  const body = new URLSearchParams({ data: query })
  return getJson<T>(url, { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }, 70000)
}
