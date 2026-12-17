<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { LEG_MODES, PLACE_GROUP_LABELS, PLACE_TYPES, kindColors, legStyles, modeIcon, formatDistance, type Place, type PlaceGroup, type PlaceKind } from '@tms/shared'
import { api, json } from '../api'
import { useStudio } from '../store'
import { useUi } from '../ui'

const s = useStudio()
const ui = useUi()

// ---------- search ----------
interface Hit { name: string; nameLocal?: string; coord: [number, number]; address?: string; addressLocal?: string; kind: PlaceKind; osmRef?: string }
const q = ref('')
/** '' searches every kind of place by name; otherwise only that type, within about 60 km of the map. */
const type = ref('')
const typeGroups = (Object.keys(PLACE_GROUP_LABELS) as PlaceGroup[]).map((g) => ({ id: g, label: PLACE_GROUP_LABELS[g], types: PLACE_TYPES.filter((t) => t.group === g) }))
const hits = ref<Hit[]>([])
const searching = ref(false)
const searchErr = ref('')
let t: ReturnType<typeof setTimeout> | undefined
watch([q, type], ([v]) => {
  clearTimeout(t)
  if (v.trim().length < 2) { hits.value = []; searchErr.value = ''; return }
  t = setTimeout(async () => {
    searching.value = true
    try {
      const r = await json<{ results: Hit[]; error?: string }>(await api.api.search.$get({ query: { q: v.trim(), lng: String(ui.mapCenter[0]), lat: String(ui.mapCenter[1]), ...(type.value ? { types: type.value } : {}) } }))
      hits.value = r.results
      searchErr.value = r.error ?? ''
    } finally { searching.value = false }
  }, 300)
})

function ensureDay(): string {
  if (!s.trip!.days.length) s.addDay()
  return s.activeDayId ?? s.trip!.days[0].id
}

async function addHit(h: Hit) {
  const place = s.newPlace(h.kind, h.name, h.coord, { nameLocal: h.nameLocal, address: h.address, osmRef: h.osmRef })
  await s.addPlaceToDay(ensureDay(), place)
  ui.flyTo(place.coord, 13)
  q.value = ''
  hits.value = []
}
/** Adds the search result as an independent marker: no leg is drawn to it. */
function addHitAsMarker(h: Hit) {
  const place = s.newPlace(h.kind, h.name, h.coord, { nameLocal: h.nameLocal, address: h.address, osmRef: h.osmRef })
  s.addMarkerToDay(ensureDay(), place)
  ui.flyTo(place.coord, 14)
  q.value = ''
  hits.value = []
}

// ---------- drag to reorder ----------
const dragging = ref<{ day: string; index: number } | null>(null)
const over = ref<{ day: string; index: number } | null>(null)
function drop(dayId: string, index: number) {
  const d = dragging.value
  dragging.value = null
  over.value = null
  if (!d || d.day !== dayId || d.index === index) return
  const day = s.trip!.days.find((x) => x.id === dayId)!
  const [moved] = day.items.splice(d.index, 1)
  day.items.splice(index, 0, moved)
}

// ---------- per-day tools ----------
const legMode = computed({ get: () => s.newLegMode, set: (v) => (s.newLegMode = v) })
const fromId = ref('')
const toId = ref('')
const dayPlaces = computed(() => {
  const out: Place[] = []
  for (const it of s.activeDay?.items ?? []) if (it.type === 'place' && !it.place.independent) out.push(it.place)
  return out
})
const otherPlaces = computed(() => {
  const inDay = new Set(dayPlaces.value.map((p) => p.id))
  return [...s.placeMap.values()].filter((p) => !inDay.has(p.id))
})
const reuse = ref('')
function addReuse() {
  const p = s.placeMap.get(reuse.value)
  if (p && s.activeDay) s.addPlaceToDay(s.activeDay.id, p)
  reuse.value = ''
}
function addMarkerAtCentre() {
  if (!s.activeDay) return
  const m = s.newPlace('viewpoint', 'New marker', [...ui.mapCenter] as [number, number])
  s.addMarkerToDay(s.activeDay.id, m)
}
function connect() {
  if (s.activeDay && fromId.value && toId.value && fromId.value !== toId.value) s.addLeg(s.activeDay.id, fromId.value, toId.value, legMode.value)
}
async function gpx(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0]
  if (!f || !s.activeDay) return
  try { await s.importGpx(null, s.activeDay.id, await f.text(), f.name) } catch { s.say('That file has no track points.', 'warn') }
  ;(e.target as HTMLInputElement).value = ''
}

function selectDay(id: string) { s.activeDayId = id; s.selection = { kind: 'day', id } }
function pick(dayId: string, sel: any) { s.activeDayId = dayId; s.selection = sel }
function isSel(kind: string, id: string) { return s.selection.kind === kind && (s.selection as any).id === id }
</script>

<template>
  <div class="outline">
    <div class="search">
      <input v-model="q" type="search" :placeholder="type ? 'Name of the stop, port or station (English or 日本語)' : 'Search in English or 日本語 (hotel, station, viewpoint…)'" />
      <select v-model="type" aria-label="Type of place" :title="type ? 'Searches this type within about 60 km of the map centre' : 'Search every kind of place'">
        <option value="">Any place</option>
        <optgroup v-for="g in typeGroups" :key="g.id" :label="g.label">
          <option v-for="tp in g.types" :key="tp.id" :value="tp.id">{{ tp.label }}</option>
        </optgroup>
      </select>
      <ul v-if="hits.length || searching || searchErr" class="hits">
        <li v-if="searching" class="muted">Searching…</li>
        <li v-else-if="q.trim().length >= 2 && !hits.length && !searchErr" class="muted">Nothing found{{ type ? ' near the map centre. Pan the map closer, or try the Japanese name.' : '.' }}</li>
        <li v-if="searchErr" class="muted">{{ searchErr }}</li>
        <li v-for="h in hits" :key="h.name + h.coord.join()">
          <button @click="addHit(h)">
            <span class="dot" :style="{ background: kindColors[h.kind] }"></span>
            <span class="grow"><b>{{ h.name }}</b><span v-if="h.nameLocal" class="local">{{ h.nameLocal }}</span><small>{{ h.address }}</small></span>
            <span class="plus">+</span>
          </button>
          <button class="as-marker" title="Add as an independent marker: a point of interest that no leg connects to" @click="addHitAsMarker(h)">◦ Marker</button>
        </li>
      </ul>
    </div>

    <button class="trip-row" :class="{ on: s.selection.kind === 'trip' }" @click="s.selection = { kind: 'trip' }">
      <b>{{ s.trip!.title }}</b><small>Trip details</small>
    </button>

    <section v-for="(d, di) in s.trip!.days" :key="d.id" class="day" :class="{ active: s.activeDayId === d.id }">
      <header :class="{ on: isSel('day', d.id) }" @click="selectDay(d.id)">
        <span class="num">{{ di + 1 }}</span>
        <span class="grow">{{ d.title || 'Untitled day' }}</span>
        <button class="icon" title="Move up" @click.stop="s.moveDay(d.id, -1)">↑</button>
        <button class="icon" title="Move down" @click.stop="s.moveDay(d.id, 1)">↓</button>
      </header>

      <ol class="items" @dragover.prevent>
        <li v-for="(it, i) in d.items" :key="it.type === 'place' ? it.place.id + i : it.leg.id"
            :class="{ leg: it.type === 'leg', marker: it.type === 'place' && it.place.independent, over: over?.day === d.id && over.index === i }"
            draggable="true"
            @dragstart="dragging = { day: d.id, index: i }"
            @dragover.prevent="over = { day: d.id, index: i }"
            @drop.prevent="drop(d.id, i)"
            @dragend="dragging = null; over = null">
          <button v-if="it.type === 'place'" :class="{ on: isSel('place', it.place.id) }" @click="pick(d.id, { kind: 'place', id: it.place.id })">
            <span class="dot" :class="{ ring: it.place.independent }" :style="{ background: kindColors[it.place.kind], color: kindColors[it.place.kind] }"></span>
            <span class="grow">{{ it.place.name }}<small v-if="it.place.independent" class="tag">marker</small><span v-if="it.place.nameLocal" class="local inline">{{ it.place.nameLocal }}</span></span>
          </button>
          <button v-else :class="{ on: isSel('leg', it.leg.id) }" @click="pick(d.id, { kind: 'leg', id: it.leg.id })">
            <span class="line" :style="{ borderColor: legStyles[it.leg.mode].color }"></span>
            <span class="grow"><span class="mi" v-html="modeIcon(it.leg.mode, 14)"></span> {{ it.leg.label || legStyles[it.leg.mode].label }}
              <em>{{ formatDistance(it.leg.distanceM) }}<template v-if="it.leg.path.source === 'straight'"> · straight</template></em></span>
          </button>
        </li>
        <li v-if="!d.items.length" class="muted pad">No stops yet. Search above, or right-click the map.</li>
      </ol>
    </section>

    <button class="btn ghost add-day" @click="s.addDay()">+ Add day</button>

    <section v-if="s.activeDay" class="tools">
      <h4>Add to “{{ s.activeDay.title }}”</h4>
      <label class="check"><input v-model="s.autoConnect" type="checkbox" /> Connect new places with a</label>
      <select v-model="legMode">
        <option v-for="m in LEG_MODES" :key="m" :value="m">{{ legStyles[m].label }}</option>
      </select>
      <div v-if="dayPlaces.length > 1" class="connect">
        <select v-model="fromId"><option value="">From…</option><option v-for="p in dayPlaces" :key="p.id" :value="p.id">{{ p.name }}</option></select>
        <select v-model="toId"><option value="">To…</option><option v-for="p in dayPlaces" :key="p.id" :value="p.id">{{ p.name }}</option></select>
        <button class="btn small" :disabled="!fromId || !toId" @click="connect">Connect</button>
      </div>
      <div v-if="otherPlaces.length" class="connect">
        <select v-model="reuse" @change="addReuse"><option value="">Reuse a place from another day…</option><option v-for="p in otherPlaces" :key="p.id" :value="p.id">{{ p.name }}</option></select>
      </div>
      <button class="btn ghost small" title="Drops a marker at the centre of the map, after the selected item. Move it by dragging its pin." @click="addMarkerAtCentre">+ Independent marker</button>
      <label class="btn ghost small file">Import GPX hike<input type="file" accept=".gpx" hidden @change="gpx" /></label>
    </section>
  </div>
</template>
