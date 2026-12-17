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
export const previewSrc = (tripId: string) => `${conn.base}/preview/${tripId}/index.html?token=${encodeURIComponent(conn.token)}`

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
