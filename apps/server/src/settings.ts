import { z } from 'zod'
import { settingGet, settingSet, type Db } from './db'

/** Secrets (API keys) pass through this interface so Electron can use safeStorage. */
export interface SecretStore {
  encrypt(plain: string): string
  decrypt(stored: string): string
}
export const plainSecretStore: SecretStore = {
  encrypt: (s) => 'plain:' + Buffer.from(s, 'utf8').toString('base64'),
  decrypt: (s) => (s.startsWith('plain:') ? Buffer.from(s.slice(6), 'base64').toString('utf8') : s)
}

const ProviderEnum = z.enum(['osrm', 'valhalla', 'geoapify', 'ors'])

export const SettingsSchema = z.object({
  geoapifyKey: z.string().default(''),
  orsKey: z.string().default(''),
  overpassUrl: z.string().default('https://overpass-api.de/api/interpreter'),
  photonUrl: z.string().default('https://photon.komoot.io'),
  osrmUrl: z.string().default('https://routing.openstreetmap.de'),
  valhallaUrl: z.string().default('https://valhalla1.openstreetmap.de'),
  // The free OSM routers are the default; Geoapify / openrouteservice are optional upgrades that need a key.
  routerForCar: ProviderEnum.default('osrm'),
  routerForWalk: ProviderEnum.default('valhalla'),
  routerForHike: ProviderEnum.default('valhalla'),
  // Publishing to Cloudflare Pages. The account id is optional: it is looked up from the token when empty.
  cloudflareToken: z.string().default(''),
  cloudflareAccountId: z.string().default(''),
  // only for the legacy Global API Key, which Cloudflare accepts as key + account email
  cloudflareEmail: z.string().default('')
})
export type Settings = z.infer<typeof SettingsSchema>

export const SECRET_KEYS = ['geoapifyKey', 'orsKey', 'cloudflareToken'] as const
/** Tied to one person's accounts, so never copied into a seed (and so never bundled into the app). */
const PRIVATE_KEYS = [...SECRET_KEYS, 'cloudflareAccountId', 'cloudflareEmail'] as const
/** Settings that are safe to copy between installs (everything except API keys and account ids). */
export const PORTABLE_SETTING_KEYS = Object.keys(SettingsSchema.shape).filter((k) => !(PRIVATE_KEYS as readonly string[]).includes(k)) as (keyof Settings)[]
/** The same list as a zod mask, for parsing a seed. */
export const PRIVATE_SETTING_MASK = Object.fromEntries(PRIVATE_KEYS.map((k) => [k, true])) as Record<(typeof PRIVATE_KEYS)[number], true>

export function loadSettings(db: Db, secrets: SecretStore): Settings {
  const raw: Record<string, unknown> = {}
  for (const k of Object.keys(SettingsSchema.shape)) {
    const v = settingGet(db, k)
    if (v === undefined) continue
    raw[k] = (SECRET_KEYS as readonly string[]).includes(k) ? secrets.decrypt(v) : v
  }
  return SettingsSchema.parse(raw)
}

export function saveSettings(db: Db, secrets: SecretStore, patch: Partial<Settings>) {
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue
    settingSet(db, k, (SECRET_KEYS as readonly string[]).includes(k) ? secrets.encrypt(String(v)) : String(v))
  }
}

/** For the editor: never send key values back, just whether they are set. */
export function publicSettings(s: Settings) {
  return {
    ...s, geoapifyKey: '', orsKey: '', cloudflareToken: '',
    hasGeoapifyKey: !!s.geoapifyKey, hasOrsKey: !!s.orsKey, hasCloudflareToken: !!s.cloudflareToken
  }
}
