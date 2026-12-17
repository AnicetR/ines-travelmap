import type { LegMode, PlaceKind } from './schema'
import { iconBody, kindIcons, modeIconSvg } from './icons'

/** Design tokens sampled from the Ines Travels look. */
export const theme = {
  bg: '#faf9f5',
  card: '#ffffff',
  divider: '#ece9e2',
  numberCircle: '#ebe8e1',
  badgeBg: '#fbe6e6',
  badgeInk: '#b4545a',
  ink: '#33312e',
  inkSoft: '#6d6a64'
} as const

export const kindColors: Record<PlaceKind, string> = {
  lodging: '#4b4fa8',
  ryokan: '#7a4f8a',
  restaurant: '#c66a4a',
  cafe: '#c66a4a',
  viewpoint: '#7a9a7e',
  checkpoint: '#c06a72',
  station: '#33312e',
  activity: '#c08a3e',
  onsen: '#4a8aa8',
  shrine: '#a34d3d',
  shop: '#8a6a9a',
  custom: '#6d6a64',
  busstop: '#4a5a8a',
  port: '#3b82b8',
  airport: '#5a6270',
  cablecar: '#9a6a9a',
  taxi: '#a8862e',
  rental: '#6a7a8a',
  trailhead: '#8b5e3c',
  atm: '#6f8a3e',
  medical: '#c0463e',
  toilets: '#5f8a8a',
  info: '#4a8aa8'
}

/** Lodging-type places get the day number on their pin and are drawn on top. */
export const isLodging = (kind: PlaceKind): boolean => kind === 'lodging' || kind === 'ryokan'

export const kindLabels: Record<PlaceKind, string> = {
  lodging: 'Lodging', ryokan: 'Ryokan', restaurant: 'Restaurant', cafe: 'Café', viewpoint: 'Viewpoint',
  checkpoint: 'Checkpoint', station: 'Station', activity: 'Activity', onsen: 'Onsen',
  shrine: 'Shrine / temple', shop: 'Shop', custom: 'Place',
  busstop: 'Bus stop', port: 'Port / ferry', airport: 'Airport', cablecar: 'Cable car / ropeway', taxi: 'Taxi stand',
  rental: 'Car / bike rental', trailhead: 'Trailhead', atm: 'ATM / post office', medical: 'Pharmacy / hospital',
  toilets: 'Toilets', info: 'Tourist information'
}

/** Teardrop SVG pin, 36x46. If `label` is set (lodging day number) it replaces the icon. */
export function pinSvg(kind: PlaceKind, opts: { label?: string; selected?: boolean; dim?: boolean } = {}): string {
  const color = kindColors[kind]
  const inner = opts.label
    ? `<text x="18" y="22.5" text-anchor="middle" font-family="Inter,system-ui,sans-serif" font-size="14" font-weight="700" fill="#fff">${opts.label}</text>`
    : `<g transform="translate(9 8) scale(0.75)" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${iconBody(kindIcons[kind])}</g>`
  return `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="46" viewBox="0 0 36 46" style="opacity:${opts.dim ? 0.35 : 1}">
  <path d="M18 45C18 45 3 28.5 3 17.5a15 15 0 0 1 30 0C33 28.5 18 45 18 45z" fill="${color}" stroke="#fff" stroke-width="${opts.selected ? 3 : 2}"/>
  ${inner}
</svg>`
}

export interface LegStyle {
  color: string
  width: number
  dash?: number[]
  opacity?: number
  label: string
}

export const legStyles: Record<LegMode, LegStyle> = {
  hike: { color: '#8b5e3c', width: 3.5, dash: [2, 1.5], label: 'Hike' },
  walk: { color: '#8f8c86', width: 3, dash: [0.4, 1.8], label: 'Walk' },
  bike: { color: '#3a8a6a', width: 3, label: 'Bicycle' },
  car: { color: '#33312e', width: 4, label: 'Car' },
  taxi: { color: '#33312e', width: 2.5, label: 'Taxi' },
  bus: { color: '#4a5a8a', width: 3, label: 'Bus' },
  train: { color: '#33312e', width: 3.5, label: 'Train' },
  ferry: { color: '#3b82b8', width: 3, dash: [2, 1.5], label: 'Ferry' },
  cablecar: { color: '#9a6a9a', width: 2.5, dash: [1.5, 1.5], label: 'Cable car' },
  flight: { color: '#6d6a64', width: 2.5, dash: [0.4, 1.8], label: 'Flight' }
}

/** Inline SVG icon (currentColor) for a leg mode: Lucide / Tabler, see icons.ts. */
export const modeIcon = (mode: LegMode, size = 16): string => modeIconSvg(mode, size)
