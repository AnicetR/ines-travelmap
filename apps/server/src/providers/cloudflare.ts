import { blake3 } from '@noble/hashes/blake3.js'
import { bytesToHex } from '@noble/hashes/utils.js'

/**
 * Cloudflare Pages "Direct Upload", the same protocol `wrangler pages deploy` speaks:
 * hash every file, upload the ones Cloudflare does not have yet, then create a deployment from a manifest.
 * Plus the two things a custom subdomain needs: the domain on the project and a CNAME in the zone's DNS.
 * This is the only place that talks to api.cloudflare.com (it is not subject to the FOSSGIS throttle).
 */

const API = 'https://api.cloudflare.com/client/v4'
const MAX_ASSET_SIZE = 25 * 1024 * 1024
const MAX_BUCKET_BYTES = 40 * 1024 * 1024
const MAX_BUCKET_FILES = 2000
const UPLOAD_CONCURRENCY = 3
const PRODUCTION_BRANCH = 'main'

export type Fetch = typeof fetch

/** An API token goes in a Bearer header; the legacy Global API Key (37 hex characters) needs the account email too. */
export type Auth = string | { email: string; key: string }
export const looksLikeGlobalKey = (s: string) => /^[0-9a-f]{37}$/i.test(s.trim())

/** What to send for the saved secret: a Global API Key needs the email, a token never does. */
export function authFor(secret: string, email = ''): Auth {
  const key = secret.trim()
  if (!looksLikeGlobalKey(key)) return key
  if (!email.trim()) throw new CloudflareError('That looks like the Global API Key, which Cloudflare only accepts together with your account email. Enter the email in Settings, or create an API token instead (My Profile → API Tokens).')
  return { email: email.trim(), key }
}

export class CloudflareError extends Error {
  constructor(message: string, readonly status?: number) { super(message) }
}

interface Envelope<T> { success: boolean; errors?: { code?: number; message: string }[]; result: T }

async function call<T>(f: Fetch, auth: Auth, path: string, init: { method?: string; json?: unknown; form?: FormData } = {}): Promise<T> {
  const headers: Record<string, string> = typeof auth === 'string' ? { Authorization: `Bearer ${auth}` } : { 'X-Auth-Email': auth.email, 'X-Auth-Key': auth.key }
  let body: BodyInit | undefined
  if (init.json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(init.json) }
  if (init.form) body = init.form
  const res = await f(`${API}${path}`, { method: init.method ?? 'GET', headers, body, signal: AbortSignal.timeout(120_000) })
  const text = await res.text()
  let env: Envelope<T> | undefined
  try { env = JSON.parse(text) } catch { /* not JSON */ }
  if (!res.ok || !env?.success) {
    const detail = env?.errors?.map((e) => e.message).join('; ') || text.slice(0, 200) || res.statusText
    const hint = res.status === 401 || res.status === 403 ? ' (check the API token and its permissions in Settings)'
      : res.status === 400 && /authorization|header/i.test(detail) ? ' (the token is not in a form Cloudflare accepts: paste an API token, not a certificate or another service\'s key)' : ''
    throw new CloudflareError(`Cloudflare ${res.status}: ${detail}${hint}`, res.status)
  }
  return env.result
}

// ---------- account and zones ----------

export interface Zone { id: string; name: string }

export async function listAccounts(f: Fetch, token: Auth): Promise<{ id: string; name: string }[]> {
  return call(f, token, '/accounts?per_page=50')
}

/** Active zones (domains) the token can see, optionally limited to one account. */
export async function listZones(f: Fetch, token: Auth, accountId?: string): Promise<Zone[]> {
  const out: Zone[] = []
  for (let page = 1; page <= 20; page++) {
    const q = new URLSearchParams({ status: 'active', per_page: '50', page: String(page) })
    if (accountId) q.set('account.id', accountId)
    const zones = await call<Zone[]>(f, token, `/zones?${q}`)
    out.push(...zones.map((z) => ({ id: z.id, name: z.name })))
    if (zones.length < 50) break
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

// ---------- projects ----------

export interface Project { name: string; subdomain: string }

export async function ensureProject(f: Fetch, token: Auth, accountId: string, name: string): Promise<Project> {
  const base = `/accounts/${accountId}/pages/projects`
  try {
    return await call<Project>(f, token, `${base}/${name}`)
  } catch (e) {
    if (!(e instanceof CloudflareError) || e.status !== 404) throw e
  }
  // no `source`: a Direct Upload project
  return call<Project>(f, token, base, { method: 'POST', json: { name, production_branch: PRODUCTION_BRANCH } })
}

/** `<sub>.<domain>` to a Pages project name: lowercase letters, digits and dashes, at most 58 characters. */
export function projectNameFor(hostname: string): string {
  return ('tms-' + hostname.toLowerCase().replace(/[^a-z0-9]+/g, '-')).replace(/-+$/g, '').slice(0, 58).replace(/-+$/g, '')
}

// ---------- direct upload ----------

const TYPES: Record<string, string> = {
  html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', map: 'application/json',
  webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', svg: 'image/svg+xml', ico: 'image/x-icon',
  woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', txt: 'text/plain', xml: 'application/xml', pbf: 'application/x-protobuf', enc: 'application/json'
}
const extOf = (path: string) => (path.includes('.') ? path.slice(path.lastIndexOf('.') + 1).toLowerCase() : '')

/** Wrangler's asset hash: BLAKE3 over the base64 of the file followed by its extension, 32 hex characters. */
export function assetHash(bytes: Uint8Array, path: string): string {
  const input = Buffer.from(Buffer.from(bytes).toString('base64') + extOf(path), 'utf8')
  return bytesToHex(blake3(input)).slice(0, 32)
}

export interface DeployResult { id: string; url: string; files: number; uploaded: number }

/** `files` keys are site paths without a leading slash ("index.html", "photos/abc.webp"). */
export async function deploy(f: Fetch, token: Auth, accountId: string, project: string, files: Map<string, Uint8Array>): Promise<DeployResult> {
  const entries = [...files].filter(([p]) => !p.endsWith('.DS_Store')).map(([path, bytes]) => {
    if (bytes.byteLength > MAX_ASSET_SIZE) throw new CloudflareError(`${path} is larger than 25 MiB, the limit for a file on Cloudflare Pages.`)
    return { path, bytes, hash: assetHash(bytes, path) }
  })
  if (entries.length > 20_000) throw new CloudflareError('More than 20,000 files: too many for Cloudflare Pages on the free plan.')

  let jwt = ''
  const refreshJwt = async () => { jwt = (await call<{ jwt: string }>(f, token, `/accounts/${accountId}/pages/projects/${project}/upload-token`)).jwt }
  /** Asset endpoints authenticate with the upload JWT, which can expire: renew it once and retry. */
  const asset = async <T>(path: string, json: unknown): Promise<T> => {
    for (let attempt = 1; ; attempt++) {
      try { return await call<T>(f, jwt, path, { method: 'POST', json }) } catch (e) {
        const err = e as CloudflareError
        if (attempt >= 4) throw e
        if (err.status === 401) await refreshJwt()
        else if (err.status === undefined || err.status >= 500 || err.status === 429) await new Promise((r) => setTimeout(r, 500 * 2 ** attempt))
        else throw e
      }
    }
  }
  await refreshJwt()

  const hashes = [...new Set(entries.map((e) => e.hash))]
  const missing = new Set(await asset<string[]>('/pages/assets/check-missing', { hashes }))
  const toUpload = new Map<string, (typeof entries)[number]>()
  for (const e of entries) if (missing.has(e.hash)) toUpload.set(e.hash, e)

  const buckets: (typeof entries)[] = [[]]
  let size = 0
  for (const e of [...toUpload.values()].sort((a, b) => b.bytes.byteLength - a.bytes.byteLength)) {
    let cur = buckets[buckets.length - 1]
    if (cur.length && (size + e.bytes.byteLength > MAX_BUCKET_BYTES || cur.length >= MAX_BUCKET_FILES)) { cur = []; buckets.push(cur); size = 0 }
    cur.push(e)
    size += e.bytes.byteLength
  }
  const queue = buckets.filter((b) => b.length)
  await Promise.all(Array.from({ length: Math.min(UPLOAD_CONCURRENCY, queue.length) }, async () => {
    for (let b = queue.shift(); b; b = queue.shift()) {
      await asset('/pages/assets/upload', b.map((e) => ({
        key: e.hash, value: Buffer.from(e.bytes).toString('base64'), base64: true,
        metadata: { contentType: TYPES[extOf(e.path)] ?? 'application/octet-stream' }
      })))
    }
  }))
  // lets the next deployment skip these files; Wrangler also carries on if this one fails
  await asset('/pages/assets/upsert-hashes', { hashes }).catch(() => undefined)

  const form = new FormData()
  form.set('manifest', JSON.stringify(Object.fromEntries(entries.map((e) => [`/${e.path}`, e.hash]))))
  form.set('branch', PRODUCTION_BRANCH)
  form.set('commit_message', 'Trip Map Studio export')
  const d = await call<{ id: string; url: string }>(f, token, `/accounts/${accountId}/pages/projects/${project}/deployments`, { method: 'POST', form })
  return { id: d.id, url: d.url, files: entries.length, uploaded: toUpload.size }
}

// ---------- custom domain and DNS ----------

export interface DomainState { name: string; status: string; error?: string }

const domainState = (d: { name: string; status: string; validation_data?: { error_message?: string }; verification_data?: { error_message?: string } }): DomainState =>
  ({ name: d.name, status: d.status, error: d.validation_data?.error_message || d.verification_data?.error_message || undefined })

export async function getDomain(f: Fetch, token: Auth, accountId: string, project: string, hostname: string): Promise<DomainState | undefined> {
  try {
    return domainState(await call(f, token, `/accounts/${accountId}/pages/projects/${project}/domains/${hostname}`))
  } catch (e) {
    if (e instanceof CloudflareError && e.status === 404) return undefined
    throw e
  }
}

export async function ensureDomain(f: Fetch, token: Auth, accountId: string, project: string, hostname: string): Promise<DomainState> {
  const existing = await getDomain(f, token, accountId, project, hostname)
  if (existing) return existing
  return domainState(await call(f, token, `/accounts/${accountId}/pages/projects/${project}/domains`, { method: 'POST', json: { name: hostname } }))
}

/** Fails early, before anything is uploaded, if the token cannot edit this zone's DNS (the CNAME is the last step). */
export async function checkDnsAccess(f: Fetch, token: Auth, zoneId: string, domain: string): Promise<void> {
  try {
    await call(f, token, `/zones/${zoneId}/dns_records?per_page=1`)
  } catch (e) {
    if (e instanceof CloudflareError && (e.status === 401 || e.status === 403)) {
      throw new CloudflareError(`This token cannot read or edit the DNS records of ${domain}. Edit the token in Cloudflare (My Profile → API Tokens) and add Zone · DNS · Edit for ${domain}, with the zone included in its Zone Resources. Nothing was uploaded.`, e.status)
    }
    throw e
  }
}

/**
 * Points `hostname` at the Pages project. Never overwrites: a record that already exists and points
 * somewhere else is an error the user has to resolve.
 */
export async function ensureCname(f: Fetch, token: Auth, zoneId: string, hostname: string, target: string): Promise<'created' | 'exists'> {
  const found = await call<{ id: string; type: string; content: string }[]>(f, token, `/zones/${zoneId}/dns_records?${new URLSearchParams({ name: hostname })}`)
  if (found.length) {
    const r = found[0]
    if (r.type === 'CNAME' && r.content.toLowerCase() === target.toLowerCase()) return 'exists'
    throw new CloudflareError(`${hostname} already has a ${r.type} record (${r.content}) in Cloudflare DNS. Delete it there or pick another subdomain.`)
  }
  await call(f, token, `/zones/${zoneId}/dns_records`, { method: 'POST', json: { type: 'CNAME', name: hostname, content: target, proxied: true, ttl: 1 } })
  return 'created'
}
