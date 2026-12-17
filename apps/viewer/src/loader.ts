import { decryptJson, decryptWithKey, exportKeyB64, importKeyB64, TripSchema, type EncryptedBlob, type Trip } from '@tms/shared'

export type LoadResult =
  | { kind: 'ok'; trip: Trip }
  | { kind: 'locked'; blob: EncryptedBlob }
  | { kind: 'error'; message: string }

async function tryFetch(url: string): Promise<Response | undefined> {
  try {
    const r = await fetch(url, { cache: 'no-cache' })
    return r.ok ? r : undefined
  } catch {
    return undefined
  }
}

const storeKey = (b: EncryptedBlob) => `tms-key:${b.salt}`

export async function loadTrip(): Promise<LoadResult> {
  const plain = await tryFetch('trip.json')
  if (plain) {
    try {
      return { kind: 'ok', trip: TripSchema.parse(await plain.json()) }
    } catch (e) {
      return { kind: 'error', message: 'This trip file could not be read.' }
    }
  }
  const enc = await tryFetch('trip.enc')
  if (!enc) return { kind: 'error', message: 'No trip data was found next to this page.' }
  const blob = (await enc.json()) as EncryptedBlob
  // try a remembered key first
  const saved = localStorage.getItem(storeKey(blob))
  if (saved) {
    try {
      const json = await decryptWithKey(blob, await importKeyB64(saved))
      return { kind: 'ok', trip: TripSchema.parse(JSON.parse(json)) }
    } catch {
      localStorage.removeItem(storeKey(blob))
    }
  }
  return { kind: 'locked', blob }
}

/** Returns the trip, or undefined for a wrong password. */
export async function unlock(blob: EncryptedBlob, password: string, remember: boolean): Promise<Trip | undefined> {
  try {
    const json = await decryptJson(blob, password)
    const trip = TripSchema.parse(JSON.parse(json))
    if (remember) localStorage.setItem(storeKey(blob), await exportKeyB64(blob, password))
    return trip
  } catch {
    return undefined
  }
}
