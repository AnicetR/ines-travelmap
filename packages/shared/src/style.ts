import type { LegMode, PlaceKind } from './schema'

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

export const kindLabels: Record<PlaceKind, string> = {
  lodging: 'Lodging', restaurant: 'Restaurant', cafe: 'Café', viewpoint: 'Viewpoint',
  checkpoint: 'Checkpoint', station: 'Station', activity: 'Activity', onsen: 'Onsen',
  shrine: 'Shrine / temple', shop: 'Shop', custom: 'Place',
  busstop: 'Bus stop', port: 'Port / ferry', airport: 'Airport', cablecar: 'Cable car / ropeway', taxi: 'Taxi stand',
  rental: 'Car / bike rental', trailhead: 'Trailhead', atm: 'ATM / post office', medical: 'Pharmacy / hospital',
  toilets: 'Toilets', info: 'Tourist information'
}

/** 24x24 inner icon paths (stroke icons), drawn white inside the pin. */
const icons: Record<PlaceKind, string> = {
  lodging: '<path d="M3 18v-7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v7M3 15h18M7 9V7h4v2"/>',
  restaurant: '<path d="M7 3v8M5 3v4a2 2 0 0 0 4 0V3M7 11v10M17 3c-2 2-2.5 5-2.5 8h2.5v10"/>',
  cafe: '<path d="M4 8h12v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4zM16 9h2a2 2 0 0 1 0 5h-2M7 3v2M11 3v2"/>',
  viewpoint: '<path d="M2 19l7-11 4 6 3-4 6 9z"/>',
  checkpoint: '<path d="M6 21V4M6 5h11l-2 3.5 2 3.5H6"/>',
  station: '<path d="M7 3h10a2 2 0 0 1 2 2v9a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V5a2 2 0 0 1 2-2zM5 11h14M8 21l2-4M16 21l-2-4"/>',
  activity: '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.5 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z"/>',
  onsen: '<path d="M8 4c-1.5 2 1.5 3 0 5M12 4c-1.5 2 1.5 3 0 5M16 4c-1.5 2 1.5 3 0 5M3 14h18v1a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5z"/>',
  shrine: '<path d="M3 6h18M5 9h14M7 9v12M17 9v12M4 6c1 1.5 3 2 8 2s7-.5 8-2"/>',
  shop: '<path d="M4 9l1.5-5h13L20 9M4 9v11h16V9M4 9a3 3 0 0 0 5.3 1.9A3 3 0 0 0 14.7 10.9 3 3 0 0 0 20 9"/>',
  custom: '<circle cx="12" cy="12" r="3.5"/>',
  busstop: '<path d="M4 5h16v11H4zM4 11h16M7 16v3M17 16v3M8 13.5h.01M16 13.5h.01"/>',
  port: '<path d="M12 7v13M8 11h8M5 14c0 3.5 3 6 7 6s7-2.5 7-6M12 3.2a1.8 1.8 0 1 0 .01 0"/>',
  airport: '<path d="M21 15l-8-4.5V5a1.5 1.5 0 0 0-3 0v5.5L2 15v2l8-2.2v4L8 20.3V22l4-1 4 1v-1.7l-2-1.5v-4L21 17z"/>',
  cablecar: '<path d="M3 5l18 3M12 6.5v4M7 10.5h10v8H7zM7 14h10"/>',
  taxi: '<path d="M5 15l1.5-5.5h11L19 15M3.5 15h17v4h-17zM7 19v1.5M17 19v1.5M10 6h4v3.5h-4z"/>',
  rental: '<circle cx="8" cy="14" r="3.5"/><path d="M10.5 11.5L20 4M16 8l3 3"/>',
  trailhead: '<path d="M12 3v18M6 6h10l2.5 2.5L16 11H6zM18 14H8l-2.5 2.5L8 19h10z"/>',
  atm: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 7.5L12 12l3.5-4.5M8.5 12.5h7M8.5 15.5h7M12 12v7"/>',
  medical: '<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"/>',
  toilets: '<circle cx="7" cy="5" r="1.5"/><circle cx="17" cy="5" r="1.5"/><path d="M5 9.5h4v5.5H8v5.5H6V15H5zM15 9.5h4l1 5.5h-1.5v5.5h-1.5V15H15zM12 8v13"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>'
}

/** Teardrop SVG pin, 36x46. If `label` is set (lodging day number) it replaces the icon. */
export function pinSvg(kind: PlaceKind, opts: { label?: string; selected?: boolean; dim?: boolean } = {}): string {
  const color = kindColors[kind]
  const inner = opts.label
    ? `<text x="18" y="22.5" text-anchor="middle" font-family="Inter,system-ui,sans-serif" font-size="14" font-weight="700" fill="#fff">${opts.label}</text>`
    : `<g transform="translate(9.5 8.5) scale(0.7)" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${icons[kind]}</g>`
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
  car: { color: '#33312e', width: 4, label: 'Car' },
  taxi: { color: '#33312e', width: 2.5, label: 'Taxi' },
  bus: { color: '#4a5a8a', width: 3, label: 'Bus' },
  train: { color: '#33312e', width: 3.5, label: 'Train' },
  ferry: { color: '#3b82b8', width: 3, dash: [2, 1.5], label: 'Ferry' },
  cablecar: { color: '#9a6a9a', width: 2.5, dash: [1.5, 1.5], label: 'Cable car' },
  flight: { color: '#6d6a64', width: 2.5, dash: [0.4, 1.8], label: 'Flight' }
}

export const modeEmoji: Record<LegMode, string> = {
  hike: '🥾', walk: '🚶', car: '🚗', taxi: '🚕', train: '🚆', bus: '🚌', ferry: '⛴️', cablecar: '🚠', flight: '✈️'
}
