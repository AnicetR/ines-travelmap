// Electron needs better-sqlite3 built for its own Node ABI, while tests and the dev server need the normal one.
// Instead of swapping one build for the other in node_modules, keep Electron's copy in apps/desktop/native/
// (the app loads it through the `nativeBinding` option) and leave node_modules on the Node build.
//
//   node scripts/prepare-native.mjs [--if-missing]
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const target = join(here, '../native/better_sqlite3.node')
if (process.argv.includes('--if-missing') && existsSync(target)) process.exit(0)

const requireFromHere = createRequire(join(here, '../package.json'))
const electronVersion = requireFromHere('electron/package.json').version
const requireFromServer = createRequire(join(here, '../../server/package.json'))
const pkgDir = dirname(requireFromServer.resolve('better-sqlite3/package.json'))
// prebuild-install is better-sqlite3's own dependency, so resolve it from there (pnpm does not hoist it)
const prebuild = join(dirname(createRequire(join(pkgDir, 'package.json')).resolve('prebuild-install/package.json')), 'bin.js')

const run = (...args) => execFileSync(process.execPath, [prebuild, ...args], { cwd: pkgDir, stdio: 'inherit' })
const built = join(pkgDir, 'build/Release/better_sqlite3.node')
try {
  console.log(`Fetching better-sqlite3 for Electron ${electronVersion} (${process.platform}-${process.arch})…`)
  run('-r', 'electron', '-t', electronVersion, '--force')
  mkdirSync(dirname(target), { recursive: true })
  copyFileSync(built, target)
  console.log('Saved', target)
} catch (e) {
  console.error('\nCould not fetch a prebuilt better-sqlite3 for Electron:', e.message)
  console.error('Build it from source instead:  pnpm --filter @tms/desktop exec electron-rebuild -f -w better-sqlite3')
  process.exitCode = 1
} finally {
  // always put the Node build back so tests and the dev server keep working
  try { run('-r', 'node', '--force') } catch { console.error('Could not restore the Node build: run "pnpm rebuild better-sqlite3".') }
}
