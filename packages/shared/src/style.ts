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
  custom: '#6d6a64'
}

export const kindLabels: Record<PlaceKind, string> = {
  lodging: 'Lodging', restaurant: 'Restaurant', cafe: 'Café', viewpoint: 'Viewpoint',
  checkpoint: 'Checkpoint', station: 'Station', activity: 'Activity', onsen: 'Onsen',
  shrine: 'Shrine / temple', shop: 'Shop', custom: 'Place'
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
  custom: '<circle cx="12" cy="12" r="3.5"/>'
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
