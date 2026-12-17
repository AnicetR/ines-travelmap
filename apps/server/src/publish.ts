import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { z } from 'zod'
import type { Trip } from '@tms/shared'
import { settingGet, settingSet, type Db } from './db'
import {
  CloudflareError, authFor, checkDnsAccess, deploy, ensureCname, ensureDomain, ensureProject, getDomain, listAccounts, listZones, projectNameFor,
  type Auth, type DomainState, type Fetch, type Zone
} from './providers/cloudflare'
import { exportTrip } from './exporter'
import type { Settings } from './settings'

export const PublishInput = z.object({
  zoneId: z.string().min(1),
  domain: z.string().min(3).describe('The domain, as Cloudflare lists it (example.com)'),
  subdomain: z.string().min(1).max(63).regex(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/, 'Use lowercase letters, digits and dashes, e.g. "kyoto-2027".')
})
export type PublishInput = z.infer<typeof PublishInput>

export interface PublishRecord extends PublishInput { url: string; project: string; publishedAt: string }

const key = (tripId: string) => `publish:${tripId}`

export function getPublishRecord(db: Db, tripId: string): PublishRecord | undefined {
  const raw = settingGet(db, key(tripId))
  if (!raw) return undefined
  try { return JSON.parse(raw) as PublishRecord } catch { return undefined }
}

function requireToken(s: Settings): Auth {
  if (!s.cloudflareToken) throw new CloudflareError('Add a Cloudflare API token in Settings first.')
  return authFor(s.cloudflareToken, s.cloudflareEmail)
}

/** The configured account id, or the only account the token can see. */
async function accountOf(f: Fetch, s: Settings): Promise<string> {
  if (s.cloudflareAccountId) return s.cloudflareAccountId
  const accounts = await listAccounts(f, requireToken(s))
  if (accounts.length === 1) return accounts[0].id
  if (!accounts.length) throw new CloudflareError('This token can see no Cloudflare account. Enter the account id in Settings.')
  throw new CloudflareError(`This token can see ${accounts.length} accounts (${accounts.map((a) => a.name).join(', ')}). Enter the account id to use in Settings.`)
}

export async function cloudflareZones(f: Fetch, s: Settings): Promise<{ accountId: string; zones: Zone[] }> {
  const token = requireToken(s)
  const accountId = await accountOf(f, s)
  return { accountId, zones: await listZones(f, token, accountId) }
}

function readFolder(root: string): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>()
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name)
      if (statSync(p).isDirectory()) walk(p)
      else files.set(relative(root, p).split('\\').join('/'), readFileSync(p))
    }
  }
  walk(root)
  return files
}

export interface PublishResult {
  url: string
  project: string
  files: number
  uploaded: number
  protected: boolean
  dns: 'created' | 'exists'
  domain: DomainState
}

/**
 * Exports the trip, uploads it as a deployment of its own Pages project and serves it on
 * `<subdomain>.<domain>`. Order matters: nothing in the user's DNS changes until the upload has worked.
 */
export async function publishTrip(
  o: { db: Db; trip: Trip; settings: Settings; input: PublishInput; viewerDist: string; photosDir: string; outDir: string; fetch?: Fetch; iterations?: number }
): Promise<PublishResult> {
  const f = o.fetch ?? fetch
  const token = requireToken(o.settings)
  const { zoneId, domain, subdomain } = o.input
  const hostname = `${subdomain}.${domain}`
  /** Says which step failed, so "Cloudflare 403" is not a guessing game. */
  const step = async <T>(what: string, run: () => Promise<T>): Promise<T> => {
    try { return await run() } catch (e) {
      if (e instanceof CloudflareError) throw new CloudflareError(`${what} failed. ${e.message}`, e.status)
      throw e
    }
  }
  const accountId = await step('Finding your Cloudflare account', () => accountOf(f, o.settings))

  // the zone must exist in this account: the editor offers only those, this stops a stale or forged id
  const zones = await step('Listing your domains', () => listZones(f, token, accountId))
  const zone = zones.find((z) => z.id === zoneId)
  if (!zone || zone.name !== domain) throw new CloudflareError(`${domain} is not an active domain on this Cloudflare account.`)

  await step('Checking DNS access', () => checkDnsAccess(f, token, zoneId, domain))

  const exported = await exportTrip({ trip: o.trip, viewerDist: o.viewerDist, photosDir: o.photosDir, outDir: o.outDir, zip: false, iterations: o.iterations })
  const project = await step('Creating the Pages project', () => ensureProject(f, token, accountId, projectNameFor(hostname)))
  const d = await step('Uploading the site', () => deploy(f, token, accountId, project.name, readFolder(exported.folder)))
  const state = await step('Adding the domain to the project', () => ensureDomain(f, token, accountId, project.name, hostname))
  const dns = await step('Creating the DNS record', () => ensureCname(f, token, zoneId, hostname, project.subdomain))

  const url = `https://${hostname}`
  const record: PublishRecord = { ...o.input, url, project: project.name, publishedAt: new Date().toISOString() }
  settingSet(o.db, key(o.trip.id), JSON.stringify(record))
  return { url, project: project.name, files: d.files, uploaded: d.uploaded, protected: exported.protected, dns, domain: state }
}

/** Certificate and domain state of an already published trip, for the "is it live yet?" check. */
export async function publishStatus(o: { db: Db; tripId: string; settings: Settings; fetch?: Fetch }): Promise<{ record: PublishRecord; domain?: DomainState } | undefined> {
  const record = getPublishRecord(o.db, o.tripId)
  if (!record) return undefined
  const f = o.fetch ?? fetch
  const accountId = await accountOf(f, o.settings)
  return { record, domain: await getDomain(f, requireToken(o.settings), accountId, record.project, `${record.subdomain}.${record.domain}`) }
}
