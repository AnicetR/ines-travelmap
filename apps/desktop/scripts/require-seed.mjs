// "dist" bundles apps/server/seed (the trip and settings a new install starts with).
// Stop early with a clear message if it has not been exported yet, instead of shipping an empty app by accident.
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const seed = join(dirname(fileURLToPath(import.meta.url)), '../../server/seed/seed.json')
if (!existsSync(seed)) {
  console.error('No seed found at apps/server/seed/seed.json.\nCreate it from your current trip and settings with:  pnpm seed:export')
  process.exit(1)
}
console.log('Bundling seed:', seed)
