import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { LngLat } from '@tms/shared'

export interface NearbyItem {
  name: string; nameLocal?: string; kind: string; category: string; coord: LngLat; distanceM: number
  website?: string; phone?: string; osmRef: string
}

export const useUi = defineStore('ui', () => {
  const leftTab = ref<'outline' | 'nearby'>('outline')
  const view = ref<'edit' | 'preview'>('edit')
  const mapCenter = ref<LngLat>([138.9, 35.4])
  const nearbyCenter = ref<LngLat | null>(null)
  const nearbyResults = ref<NearbyItem[]>([])
  const nearbySelected = ref<string | null>(null)
  const drawing = ref(false)
  const flyTarget = ref<{ coord: LngLat; zoom?: number; tick: number } | null>(null)
  const showSettings = ref(false)
  const showExport = ref(false)
  let tick = 0
  function flyTo(coord: LngLat, zoom?: number) { flyTarget.value = { coord, zoom, tick: ++tick } }
  return { leftTab, view, mapCenter, nearbyCenter, nearbyResults, nearbySelected, drawing, flyTarget, showSettings, showExport, flyTo }
})
