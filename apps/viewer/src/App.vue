<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { EncryptedBlob, Leg, Place, Trip } from '@tms/shared'
import { loadTrip } from './loader'
import { photoUrl, placeIndex, state } from './state'
import { md } from './md'
import MapView from './components/MapView.vue'
import DayCard from './components/DayCard.vue'
import PlaceCard from './components/PlaceCard.vue'
import LegCard from './components/LegCard.vue'
import PasswordGate from './components/PasswordGate.vue'

const status = ref<'loading' | 'ready' | 'locked' | 'error'>('loading')
const blob = ref<EncryptedBlob>()
const errorMsg = ref('')
const mapRef = ref<InstanceType<typeof MapView>>()
const story = ref<HTMLElement>()

const trip = computed(() => state.trip)
const intro = computed(() => md(state.trip?.intro))
let lockUntil = 0
let observer: IntersectionObserver | undefined

function setTrip(t: Trip) {
  state.trip = t
  document.title = t.title
  status.value = 'ready'
  nextTick(() => { setupObserver(); applyHash() })
}

onMounted(async () => {
  const r = await loadTrip()
  if (r.kind === 'ok') setTrip(r.trip)
  else if (r.kind === 'locked') { blob.value = r.blob; status.value = 'locked' }
  else { errorMsg.value = r.message; status.value = 'error' }
  window.addEventListener('hashchange', applyHash)
})
onBeforeUnmount(() => { observer?.disconnect(); window.removeEventListener('hashchange', applyHash) })

function setActive(i: number | null, scroll = false) {
  if (state.activeDay === i) { if (scroll) scrollToDay(i); return }
  state.activeDay = i
  state.selected = null
  const h = i === null ? '#/' : `#/day/${i + 1}`
  if (location.hash !== h) history.replaceState(null, '', h)
  if (scroll) scrollToDay(i)
}

function scrollToDay(i: number | null) {
  lockUntil = Date.now() + 900
  if (i === null) { window.scrollTo({ top: 0, behavior: 'smooth' }); return }
  const t = document.getElementById(`day-${i + 1}`)
  if (!t) return
  const offset = window.innerWidth < 900 ? window.innerHeight * 0.46 : 24
  window.scrollTo({ top: t.getBoundingClientRect().top + window.scrollY - offset, behavior: 'smooth' })
}

function applyHash() {
  const m = /^#\/day\/(\d+)/.exec(location.hash)
  if (m) {
    const i = Number(m[1]) - 1
    if (state.trip && i >= 0 && i < state.trip.days.length) setActive(i, true)
  } else if (state.trip) {
    state.activeDay = null
  }
}

/** Scroll sync: the day card nearest the upper third of the viewport becomes active. */
function setupObserver() {
  observer?.disconnect()
  const onScroll = () => {
    if (Date.now() < lockUntil || !state.trip) return
    const cards = Array.from(document.querySelectorAll<HTMLElement>('.day-card'))
    const mobile = window.innerWidth < 900
    const line = mobile ? window.innerHeight * 0.55 : window.innerHeight * 0.35
    const first = cards[0]
    if (first && first.getBoundingClientRect().top > line) { if (state.activeDay !== null) setActive(null); return }
    let cur = 0
    cards.forEach((c, i) => { if (c.getBoundingClientRect().top <= line) cur = i })
    if (state.activeDay !== cur) setActive(cur)
  }
  window.addEventListener('scroll', onScroll, { passive: true })
  observer = { disconnect: () => window.removeEventListener('scroll', onScroll) } as IntersectionObserver
}

function onSelectPlace(p: Place) {
  state.selected = { type: 'place', place: p }
  mapRef.value?.flyToPlace(p)
}
function onSelectLeg(l: Leg) {
  const idx = state.trip ? placeIndex(state.trip) : undefined
  state.selected = { type: 'leg', leg: l, from: idx?.get(l.fromPlaceId), to: idx?.get(l.toPlaceId) }
  mapRef.value?.flyToLeg(l)
}
function onSelectFromCard(it: { type: 'place' | 'leg'; id: string }) {
  if (!state.trip) return
  if (it.type === 'place') { const p = placeIndex(state.trip).get(it.id); if (p) onSelectPlace(p) }
  else for (const d of state.trip.days) for (const x of d.items) if (x.type === 'leg' && x.leg.id === it.id) onSelectLeg(x.leg)
  if (window.innerWidth < 900) window.scrollTo({ top: 0, behavior: 'smooth' })
}

watch(() => state.selected, () => {})
</script>

<template>
  <div v-if="status === 'loading'" class="center-msg">Loading…</div>
  <div v-else-if="status === 'error'" class="center-msg">{{ errorMsg }}</div>
  <PasswordGate v-else-if="status === 'locked' && blob" :blob="blob" @unlocked="setTrip" />

  <div v-else-if="trip" class="layout">
    <aside class="map-col">
      <div class="map-wrap">
        <nav class="chips" aria-label="Days">
          <button :class="{ on: state.activeDay === null }" @click="setActive(null, true)">Whole trip</button>
          <button v-for="(d, i) in trip.days" :key="d.id" :class="{ on: state.activeDay === i }" @click="setActive(i, true)">Day {{ i + 1 }}</button>
        </nav>
        <MapView ref="mapRef" :trip="trip" @select-place="onSelectPlace" @select-leg="onSelectLeg" @blank="state.selected = null" />
        <Transition name="pop">
          <PlaceCard v-if="state.selected?.type === 'place'" :key="state.selected.place.id" :place="state.selected.place" @close="state.selected = null" />
          <LegCard v-else-if="state.selected?.type === 'leg'" :key="state.selected.leg.id" :leg="state.selected.leg" :from="state.selected.from" :to="state.selected.to" @close="state.selected = null" />
        </Transition>
      </div>
    </aside>

    <main ref="story" class="story">
      <header class="hero">
        <img v-if="trip.heroPhotoId" class="hero-img" :src="photoUrl(trip.heroPhotoId)" :alt="trip.title" />
        <p class="eyebrow">Your itinerary</p>
        <h1>{{ trip.title }}</h1>
        <div class="prose intro" v-html="intro"></div>
        <a v-if="trip.cta" class="pill" :href="trip.cta.url" target="_blank" rel="noopener">{{ trip.cta.label }}</a>
      </header>

      <p class="section-label">Detailed itinerary</p>
      <DayCard v-for="(d, i) in trip.days" :key="d.id" :day="d" :index="i" @select="onSelectFromCard" />

      <footer class="foot">
        Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>
      </footer>
    </main>
  </div>
</template>
