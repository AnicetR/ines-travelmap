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
  lodging: '#6b72b8',
  ryokan: '#9a76a6',
  restaurant: '#d98a6c',
  cafe: '#d98a6c',
  viewpoint: '#8fb094',
  checkpoint: '#d08a90',
  station: '#6f7f8c',
  activity: '#d4a65e',
  onsen: '#6aa5b8',
  shrine: '#c27565',
  shop: '#a98bb5',
  custom: '#8d8a84',
  busstop: '#7585ae',
  port: '#5f9bc6',
  airport: '#7d8794',
  cablecar: '#b48ab4',
  taxi: '#c4a458',
  rental: '#8797a6',
  trailhead: '#a47c5c',
  atm: '#8fa66a',
  medical: '#d4756d',
  toilets: '#7fa5a5',
  info: '#6aa5b8'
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

/** Size of the round badge drawn for an independent marker. */
export const MARKER_SIZE = 28

/** Round badge for an independent marker: smaller than a pin, so it reads as a point along a route, not a stop. */
export function markerSvg(kind: PlaceKind, opts: { selected?: boolean; dim?: boolean } = {}): string {
  const color = kindColors[kind]
  const s = MARKER_SIZE
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${s}" viewBox="0 0 ${s} ${s}" style="opacity:${opts.dim ? 0.35 : 1}">
  <circle cx="14" cy="14" r="12" fill="${color}" stroke="#fff" stroke-width="${opts.selected ? 3 : 2}"/>
  <g transform="translate(5.5 5.5) scale(0.7)" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${iconBody(kindIcons[kind])}</g>
</svg>`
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
  hike: { color: '#a47c5c', width: 3.5, dash: [2, 1.5], label: 'Hike' },
  walk: { color: '#a8a49c', width: 3, dash: [0.4, 1.8], label: 'Walk' },
  bike: { color: '#5fa588', width: 3, label: 'Bicycle' },
  car: { color: '#5d6672', width: 4, label: 'Car' },
  taxi: { color: '#5d6672', width: 2.5, label: 'Taxi' },
  bus: { color: '#7585ae', width: 3, label: 'Bus' },
  train: { color: '#6a7a8c', width: 3.5, label: 'Train' },
  ferry: { color: '#5f9bc6', width: 3, dash: [2, 1.5], label: 'Ferry' },
  cablecar: { color: '#b48ab4', width: 2.5, dash: [1.5, 1.5], label: 'Cable car' },
  flight: { color: '#9a98a2', width: 2.5, dash: [0.4, 1.8], label: 'Flight' }
}

/** Inline SVG icon (currentColor) for a leg mode: Lucide / Tabler, see icons.ts. */
export const modeIcon = (mode: LegMode, size = 16): string => modeIconSvg(mode, size)
