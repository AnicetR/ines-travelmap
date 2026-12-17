import { hc } from 'hono/client'
import type { AppType } from '@tms/server/src/app'

/** In Electron the preload provides the address; in a normal browser (dev) use the URL hash or the dev defaults. */
function connection() {
  if (window.tms) return { base: window.tms.apiBase, token: window.tms.token }
  const h = new URLSearchParams(location.hash.slice(1))
  return { base: h.get('api') ?? 'http://127.0.0.1:8787', token: h.get('token') ?? 'dev' }
}
export const conn = connection()

export const api = hc<AppType>(conn.base, { headers: { 'x-tms-token': conn.token } })

export const photoSrc = (id: string) => `${conn.base}/photos/${id}.webp?token=${encodeURIComponent(conn.token)}`
export const previewSrc = (tripId: string) => `${conn.base}/preview/${tripId}/k-${encodeURIComponent(conn.token)}/index.html`

export async function uploadPhoto(file: File): Promise<string> {
  const fd = new FormData()
  fd.append('file', file)
  const r = await fetch(`${conn.base}/api/photos`, { method: 'POST', headers: { 'x-tms-token': conn.token }, body: fd })
  if (!r.ok) throw new Error('Photo upload failed')
  return ((await r.json()) as { id: string }).id
}

export async function json<T>(res: Response): Promise<T> {
  if (!res.ok) throw new Error(`Request failed (${res.status})`)
  return (await res.json()) as T
}

/** Downloads the trip as a zip (editable trip + photos) that another computer's Trip Map Studio can import. */
export async function downloadTripArchive(id: string): Promise<string> {
  const r = await fetch(`${conn.base}/api/trips/${encodeURIComponent(id)}/archive`, { headers: { 'x-tms-token': conn.token } })
  if (!r.ok) throw new Error(`Could not build the zip (${r.status})`)
  const name = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? 'trip.tripmap.zip'
  const url = URL.createObjectURL(await r.blob())
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return name
}

export interface ImportedTrip { id: string; title: string; photoCount: number; copied: boolean }
export async function importTripArchive(file: File): Promise<ImportedTrip> {
  const fd = new FormData()
  fd.append('file', file)
  const r = await fetch(`${conn.base}/api/trips/import`, { method: 'POST', headers: { 'x-tms-token': conn.token }, body: fd })
  const body = (await r.json().catch(() => ({}))) as Partial<ImportedTrip> & { ok?: boolean; error?: string }
  if (!r.ok || !body.ok) throw new Error(body.error ?? `Import failed (${r.status})`)
  return body as ImportedTrip
}
