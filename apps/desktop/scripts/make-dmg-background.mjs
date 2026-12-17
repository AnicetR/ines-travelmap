// Draws the installer window's background (build/dmg-background.png and the @2x retina copy) with sharp.
// The two icons sit at the positions set in package.json ("dmg.contents"): the app on the left, Applications on the right.
//
//   node scripts/make-dmg-background.mjs
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const out = join(dirname(fileURLToPath(import.meta.url)), '../build')
const W = 660
const H = 400
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <rect width="${W}" height="${H}" fill="#faf9f5"/>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" fill="none" stroke="#ece9e2"/>
  <text x="${W / 2}" y="62" text-anchor="middle" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="22" font-weight="600" fill="#33312e">Trip Map Studio</text>
  <text x="${W / 2}" y="88" text-anchor="middle" font-family="Helvetica Neue, Helvetica, Arial, sans-serif" font-size="13" fill="#7a766f">Drag the app onto Applications to install it</text>
  <!-- dashed route from the app to Applications, like the trip lines in the app -->
  <path d="M250 190 C 290 160, 330 220, 370 190" fill="none" stroke="#33312e" stroke-width="5" stroke-linecap="round" stroke-dasharray="1 12"/>
  <path d="M362 178 L 384 190 L 362 202" fill="none" stroke="#b4545a" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`

mkdirSync(out, { recursive: true })
await sharp(Buffer.from(svg), { density: 72 }).png().toFile(join(out, 'dmg-background.png'))
await sharp(Buffer.from(svg), { density: 144 }).png().toFile(join(out, 'dmg-background@2x.png'))
console.log('Wrote build/dmg-background.png and build/dmg-background@2x.png')
