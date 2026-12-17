import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

export interface Connection { port: number; token: string; file: string }

/** Folders where a running Trip Map Studio writes connection.json. */
export function candidateFiles(env: NodeJS.ProcessEnv = process.env, cwd = process.cwd()): string[] {
  const out: string[] = []
  if (env.TMS_CONNECTION_FILE) out.push(env.TMS_CONNECTION_FILE)
  if (env.TMS_DATA_DIR) out.push(join(env.TMS_DATA_DIR, 'connection.json'))
  // dev server started from the repo: look in the cwd and every parent (pnpm runs this from apps/mcp)
  for (let d = cwd, prev = ''; d !== prev; prev = d, d = dirname(d)) out.push(join(d, '.data', 'connection.json'))
  const home = homedir()
  out.push(
    join(home, 'Library', 'Application Support', 'Trip Map Studio', 'data', 'connection.json'),
    join(env.APPDATA ?? join(home, 'AppData', 'Roaming'), 'Trip Map Studio', 'data', 'connection.json'),
    join(env.XDG_CONFIG_HOME ?? join(home, '.config'), 'Trip Map Studio', 'data', 'connection.json')
  )
  return out.map((f) => resolve(f))
}

async function alive(c: { port: number; token: string }): Promise<boolean> {
  try {
    const r = await fetch(`http://127.0.0.1:${c.port}/api/tools`, { headers: { 'x-tms-token': c.token }, signal: AbortSignal.timeout(2000) })
    return r.ok
  } catch { return false }
}

/** The most recently written connection file whose server answers. */
export async function findConnection(files = candidateFiles()): Promise<Connection> {
  const found = files.filter((f) => existsSync(f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)
  for (const file of found) {
    try {
      const j = JSON.parse(readFileSync(file, 'utf8'))
      if (await alive(j)) return { port: j.port, token: j.token, file }
    } catch { /* try the next one */ }
  }
  throw new Error(
    'Trip Map Studio is not running. Open the app (or start the dev server with "pnpm dev:server") and try again.' +
    (found.length ? ` Stale connection files: ${found.join(', ')}` : '')
  )
}
