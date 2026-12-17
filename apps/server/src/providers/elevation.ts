import type { Coord } from '@tms/shared'
import { getJson } from '../http'

/** Adds elevation (m) using Open-Meteo, sampling at most `max` points and interpolating between them. */
export async function addElevation(coords: Coord[], max = 100): Promise<Coord[]> {
  if (coords.length < 2 || coords.every((c) => c[2] !== undefined)) return coords
  const step = Math.max(1, Math.ceil(coords.length / max))
  const idx: number[] = []
  for (let i = 0; i < coords.length; i += step) idx.push(i)
  if (idx[idx.length - 1] !== coords.length - 1) idx.push(coords.length - 1)
  const lat = idx.map((i) => coords[i][1].toFixed(5)).join(',')
  const lng = idx.map((i) => coords[i][0].toFixed(5)).join(',')
  let zs: number[]
  try {
    const r = await getJson<{ elevation: number[] }>(`https://api.open-meteo.com/v1/elevation?latitude=${lat}&longitude=${lng}`)
    zs = r.elevation
  } catch {
    return coords
  }
  return coords.map((c, i) => {
    const k = Math.min(Math.floor(i / step), idx.length - 2)
    const a = idx[k], b = idx[k + 1]
    const f = b === a ? 0 : (i - a) / (b - a)
    return [c[0], c[1], Math.round(zs[k] + (zs[k + 1] - zs[k]) * f)] as Coord
  })
}
