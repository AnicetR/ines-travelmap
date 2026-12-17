<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { PLACE_GROUP_LABELS, kindColors, kindLabels, type PlaceGroup, type PlaceKind } from '@tms/shared'
import { api, json } from '../api'
import { useStudio } from '../store'
import { useUi, type NearbyItem } from '../ui'

const s = useStudio()
const ui = useUi()
const cats = ref<{ key: string; label: string; kind: string; group: PlaceGroup }[]>([])
const groups = computed(() => (Object.keys(PLACE_GROUP_LABELS) as PlaceGroup[])
  .map((g) => ({ id: g, label: PLACE_GROUP_LABELS[g], items: cats.value.filter((c) => c.group === g) })).filter((g) => g.items.length))
const chosen = ref<string[]>(['lodging', 'restaurant', 'viewpoint'])
const radius = ref(2000)
const busy = ref(false)
const err = ref('')
const searched = ref(false)

onMounted(async () => { cats.value = await json(await api.api.nearby.categories.$get()) })

function useCenter() {
  const p = s.selectedPlace
  ui.nearbyCenter = p ? p.coord : ui.mapCenter
}

async function search() {
  if (!ui.nearbyCenter) useCenter()
  const c = ui.nearbyCenter!
  busy.value = true; err.value = ''
  try {
    const r = await json<{ results: NearbyItem[]; error?: string }>(await api.api.nearby.$get({
      query: { lng: String(c[0]), lat: String(c[1]), radius: String(radius.value), categories: chosen.value.join(',') }
    }))
    ui.nearbyResults = r.results
    err.value = r.error ?? ''
    searched.value = true
  } catch (e) {
    err.value = (e as Error).message
  } finally { busy.value = false }
}
function toggle(k: string) {
  chosen.value = chosen.value.includes(k) ? chosen.value.filter((x) => x !== k) : [...chosen.value, k]
}
async function add(n: NearbyItem) {
  if (!s.trip!.days.length) s.addDay()
  const dayId = s.activeDayId ?? s.trip!.days[0].id
  const place = s.newPlace(n.kind as PlaceKind, n.name, n.coord, { nameLocal: n.nameLocal, website: n.website, phone: n.phone, osmRef: n.osmRef })
  await s.addPlaceToDay(dayId, place)
  ui.nearbyResults = ui.nearbyResults.filter((r) => r.osmRef !== n.osmRef)
  s.say(`Added “${n.name}”`)
}
function clear() { ui.nearbyResults = []; ui.nearbyCenter = null; searched.value = false }
const dist = (m: number) => (m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`)
</script>

<template>
  <div class="nearby">
    <p class="hint">Find places around {{ s.selectedPlace ? `“${s.selectedPlace.name}”` : 'the middle of the map' }}. Data from OpenStreetMap.</p>
    <div v-for="g in groups" :key="g.id" class="chip-group">
      <h5>{{ g.label }}</h5>
      <div class="chips">
        <button v-for="c in g.items" :key="c.key" :class="{ on: chosen.includes(c.key) }" @click="toggle(c.key)">{{ c.label }}</button>
      </div>
    </div>
    <label class="radius">Within <b>{{ dist(radius) }}</b>
      <input v-model.number="radius" type="range" min="500" max="10000" step="500" />
    </label>
    <div class="row">
      <button class="btn" :disabled="busy || !chosen.length" @click="useCenter(); search()">{{ busy ? 'Searching…' : 'Search here' }}</button>
      <button v-if="ui.nearbyResults.length" class="btn ghost" @click="clear">Clear</button>
    </div>
    <p v-if="err" class="err">{{ err }} You can pick another Overpass server in Settings.</p>
    <p v-else-if="searched && !ui.nearbyResults.length" class="muted">Nothing found. Try a larger radius or other categories.</p>

    <ul class="results">
      <li v-for="n in ui.nearbyResults" :key="n.osmRef" :class="{ on: ui.nearbySelected === n.osmRef }" @mouseenter="ui.nearbySelected = n.osmRef" @click="ui.flyTo(n.coord, 15)">
        <span class="dot" :style="{ background: kindColors[n.kind as PlaceKind] }"></span>
        <span class="grow">
          <b>{{ n.name }}</b><span v-if="n.nameLocal" class="local">{{ n.nameLocal }}</span>
          <small>{{ kindLabels[n.kind as PlaceKind] }} · {{ dist(n.distanceM) }}<template v-if="n.website"> · <a :href="n.website" target="_blank" rel="noopener" @click.stop>website</a></template><template v-if="n.phone"> · {{ n.phone }}</template></small>
        </span>
        <button class="btn small" title="Add to the active day" @click.stop="add(n)">Add</button>
      </li>
    </ul>
  </div>
</template>
