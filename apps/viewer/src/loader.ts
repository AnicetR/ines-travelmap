import { checkPassword, TripSchema, type Access, type Trip } from '@tms/shared'

export type LoadResult =
  | { kind: 'ok'; trip: Trip }
  | { kind: 'locked'; access: Access }
  | { kind: 'error'; message: string }

async function tryFetch(url: string): Promise<Response | undefined> {
  try {
    const r = await fetch(url, { cache: 'no-cache' })
    return r.ok ? r : undefined
  } catch {
    return undefined
  }
}

/** A visitor who ticked "remember" is let in on this device until the password changes (the hash changes with it). */
const rememberKey = (a: Access) => `tms-access:${a.hash}`
const remembered = (a: Access) => { try { return localStorage.getItem(rememberKey(a)) === '1' } catch { return false } }

async function fetchTrip(): Promise<LoadResult> {
  const r = await tryFetch('trip.json')
  if (!r) return { kind: 'error', message: 'No trip data was found next to this page.' }
  try {
    return { kind: 'ok', trip: TripSchema.parse(await r.json()) }
  } catch {
    return { kind: 'error', message: 'This trip file could not be read.' }
  }
}

/** access.json exists only for a trip with a password: then the visitor is asked for it first. */
export async function loadTrip(): Promise<LoadResult> {
  const gate = await tryFetch('access.json')
  if (gate) {
    const access = (await gate.json()) as Access
    if (!remembered(access)) return { kind: 'locked', access }
  }
  return fetchTrip()
}

/** Returns the trip, or undefined for a wrong password. */
export async function unlock(access: Access, password: string, remember: boolean): Promise<Trip | undefined> {
  if (!checkPassword(access, password)) return undefined
  if (remember) { try { localStorage.setItem(rememberKey(access), '1') } catch { /* private mode: just ask again next time */ } }
  const r = await fetchTrip()
  return r.kind === 'ok' ? r.trip : undefined
}
