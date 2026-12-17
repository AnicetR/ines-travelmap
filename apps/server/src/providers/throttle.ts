/**
 * Serialises requests and keeps a fixed pause between them.
 * The pause starts when the previous request has finished, so two requests are never closer than `gapMs`.
 * The FOSSGIS routing servers ask for at most one request per second; we wait 1.5 s to stay well inside that.
 */
export interface Throttle {
  gapMs: number
  run<T>(fn: () => Promise<T>): Promise<T>
}

export function createThrottle(
  gapMs: number,
  clock: { now: () => number; sleep: (ms: number) => Promise<void> } = { now: () => Date.now(), sleep: (ms) => new Promise((r) => setTimeout(r, ms)) }
): Throttle {
  let tail: Promise<unknown> = Promise.resolve()
  let lastFinished = -Infinity
  const t: Throttle = {
    gapMs,
    run<T>(fn: () => Promise<T>): Promise<T> {
      const job = tail.then(async () => {
        const wait = lastFinished + t.gapMs - clock.now()
        if (wait > 0) await clock.sleep(wait)
        try { return await fn() } finally { lastFinished = clock.now() }
      })
      tail = job.catch(() => undefined) // a failed request must not block the queue
      return job
    }
  }
  return t
}

/** One queue for every FOSSGIS-hosted router (OSRM and Valhalla), because their limit applies per user across them. */
export const fossgisThrottle = createThrottle(1500)
