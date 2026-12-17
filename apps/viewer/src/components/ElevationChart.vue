<script setup lang="ts">
import { computed } from 'vue'
import { haversine, type Coord } from '@tms/shared'

const props = defineProps<{ coords: Coord[] }>()

const W = 320, H = 90, PAD = 6

const data = computed(() => {
  const pts = props.coords.filter((c) => c[2] !== undefined)
  if (pts.length < 2) return null
  let dist = 0
  const xs: number[] = [0]
  for (let i = 1; i < pts.length; i++) {
    dist += haversine(pts[i - 1], pts[i])
    xs.push(dist)
  }
  const zs = pts.map((p) => p[2] as number)
  const minZ = Math.min(...zs), maxZ = Math.max(...zs)
  const span = Math.max(maxZ - minZ, 10)
  const sx = (d: number) => PAD + (d / dist) * (W - PAD * 2)
  const sy = (z: number) => H - PAD - ((z - minZ) / span) * (H - PAD * 2 - 8)
  const line = xs.map((d, i) => `${sx(d).toFixed(1)},${sy(zs[i]).toFixed(1)}`).join(' ')
  return { line, area: `${sx(0)},${H - PAD} ${line} ${sx(dist)},${H - PAD}`, minZ: Math.round(minZ), maxZ: Math.round(maxZ), km: dist / 1000 }
})
</script>

<template>
  <figure v-if="data" class="elev">
    <svg :viewBox="`0 0 ${W} ${H}`" role="img" aria-label="Elevation profile">
      <polygon :points="data.area" fill="#8b5e3c" opacity="0.14" />
      <polyline :points="data.line" fill="none" stroke="#8b5e3c" stroke-width="2" stroke-linejoin="round" />
    </svg>
    <figcaption>
      <span>{{ data.minZ }} m</span>
      <span>{{ data.km.toFixed(1) }} km</span>
      <span>{{ data.maxZ }} m</span>
    </figcaption>
  </figure>
</template>
