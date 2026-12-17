const UA = 'TripMapStudio/0.1 (desktop trip map editor)'

export async function getJson<T = any>(url: string, init: RequestInit = {}, timeoutMs = 30000): Promise<T> {
  const r = await fetch(url, { ...init, headers: { 'User-Agent': UA, Accept: 'application/json', ...(init.headers ?? {}) }, signal: AbortSignal.timeout(timeoutMs) })
  if (!r.ok) throw new Error(`${new URL(url).host} responded ${r.status}`)
  return (await r.json()) as T
}
