<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  LEG_MODES, PLACE_KINDS, formatDistance, formatDuration, googleMapsUrl, kindLabels, legStyles, modeIcon,
  type LegMode, type PlaceKind
} from '@tms/shared'
import { photoSrc, uploadPhoto } from '../api'
import { useStudio } from '../store'
import { useUi } from '../ui'

const s = useStudio()
const ui = useUi()
const dragOver = ref(false)
const uploading = ref(false)

async function upload(files: FileList | File[], done: (ids: string[]) => void) {
  const imgs = Array.from(files).filter((f) => f.type.startsWith('image/'))
  if (!imgs.length) return
  uploading.value = true
  try { done(await Promise.all(imgs.map(uploadPhoto))) } catch (e) { s.say((e as Error).message, 'warn') } finally { uploading.value = false }
}

const place = computed(() => s.selectedPlace)
const leg = computed(() => s.selectedLeg)
const day = computed(() => (s.selection.kind === 'day' ? s.trip!.days.find((d) => d.id === (s.selection as any).id) ?? null : null))
const legFrom = computed(() => (leg.value ? s.placeMap.get(leg.value.fromPlaceId) : undefined))
const legTo = computed(() => (leg.value ? s.placeMap.get(leg.value.toPlaceId) : undefined))
const dayOfSel = computed(() => (s.selection.kind === 'place' || s.selection.kind === 'leg' ? s.activeDayId : null))

function dropPhotos(e: DragEvent) {
  dragOver.value = false
  if (!e.dataTransfer?.files.length) return
  if (place.value) upload(e.dataTransfer.files, (ids) => s.updatePlace(place.value!.id, { photoIds: [...place.value!.photoIds, ...ids] }))
  else if (day.value) upload(e.dataTransfer.files, (ids) => (day.value!.coverPhotoId = ids[0]))
  else if (s.selection.kind === 'trip') upload(e.dataTransfer.files, (ids) => (s.trip!.heroPhotoId = ids[0]))
}
function pickPlacePhotos(e: Event) {
  const f = (e.target as HTMLInputElement).files
  if (f && place.value) upload(f, (ids) => s.updatePlace(place.value!.id, { photoIds: [...place.value!.photoIds, ...ids] }))
}
function pickSingle(e: Event, set: (id: string) => void) {
  const f = (e.target as HTMLInputElement).files
  if (f) upload(f, (ids) => set(ids[0]))
}
function removePhoto(id: string) {
  s.updatePlace(place.value!.id, { photoIds: place.value!.photoIds.filter((p) => p !== id) })
}
function setName(v: string) {
  const p = place.value!
  const wasAuto = !p.googleMapsUrl || p.googleMapsUrl === googleMapsUrl(p.name)
  s.updatePlace(p.id, { name: v, ...(wasAuto ? { googleMapsUrl: googleMapsUrl(v) } : {}) })
}
function removeSelected() {
  if (place.value && s.activeDayId && confirm(`Remove “${place.value.name}” from this day?`)) s.removeItem(s.activeDayId, place.value.id)
  else if (leg.value && s.activeDayId) s.removeItem(s.activeDayId, leg.value.id)
}
async function gpxForLeg(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0]
  if (!f || !leg.value || !s.activeDayId) return
  try { await s.importGpx(leg.value.id, s.activeDayId, await f.text(), f.name) } catch { s.say('That file has no track points.', 'warn') }
}
function startDraw() { ui.drawing = true; s.setDrawn(leg.value!.id, []) }
function straighten() {
  const l = leg.value!
  const a = legFrom.value!, b = legTo.value!
  l.via = []
  l.path = { source: 'straight', coords: [a.coord, b.coord], inputHash: '' }
  l.distanceM = formatDistanceM(a.coord, b.coord)
}
import { haversine } from '@tms/shared'
const formatDistanceM = (a: [number, number], b: [number, number]) => haversine(a, b)
const kinds = PLACE_KINDS as readonly PlaceKind[]
function deleteDay() { if (day.value && confirm('Delete this whole day?')) s.removeDay(day.value.id) }
void dayOfSel
</script>

<template>
  <div class="inspector" :class="{ drag: dragOver }" @dragover.prevent="dragOver = true" @dragleave="dragOver = false" @drop.prevent="dropPhotos">
    <!-- PLACE -->
    <template v-if="place">
      <h3>Place</h3>
      <label>Name<input :value="place.name" @input="setName(($event.target as HTMLInputElement).value)" /></label>
      <label>Local name <small>(e.g. Japanese, shown beside the name)</small><input :value="place.nameLocal" placeholder="箱根湯本駅" lang="ja" @input="s.updatePlace(place!.id, { nameLocal: ($event.target as HTMLInputElement).value || undefined })" /></label>
      <div class="cols">
        <label>Kind<select :value="place.kind" @change="s.updatePlace(place!.id, { kind: ($event.target as HTMLSelectElement).value as PlaceKind })">
          <option v-for="k in kinds" :key="k" :value="k">{{ kindLabels[k] }}</option></select></label>
        <label>Highlight<input :value="place.highlight" placeholder="Selected lodging" @input="s.updatePlace(place!.id, { highlight: ($event.target as HTMLInputElement).value || undefined })" /></label>
      </div>
      <label>Description <small>(markdown)</small>
        <textarea rows="6" :value="place.description" @input="s.updatePlace(place!.id, { description: ($event.target as HTMLTextAreaElement).value })"></textarea></label>
      <label>Address<input :value="place.address" @input="s.updatePlace(place!.id, { address: ($event.target as HTMLInputElement).value || undefined })" /></label>
      <div class="cols">
        <label>Website<input :value="place.website" placeholder="https://" @input="s.updatePlace(place!.id, { website: ($event.target as HTMLInputElement).value || undefined })" /></label>
        <label>Phone<input :value="place.phone" @input="s.updatePlace(place!.id, { phone: ($event.target as HTMLInputElement).value || undefined })" /></label>
      </div>
      <label>“Open in Google Maps” link<input :value="place.googleMapsUrl" @input="s.updatePlace(place!.id, { googleMapsUrl: ($event.target as HTMLInputElement).value || undefined })" /></label>
      <p class="hint small">Lat/lng {{ place.coord[1].toFixed(5) }}, {{ place.coord[0].toFixed(5) }} · drag the pin on the map to move it.</p>

      <h4>Photos</h4>
      <div class="photos">
        <figure v-for="p in place.photoIds" :key="p"><img :src="photoSrc(p)" alt="" /><button title="Remove" @click="removePhoto(p)">×</button></figure>
        <label class="drop">{{ uploading ? 'Uploading…' : '+ Add photos' }}<input type="file" accept="image/*" multiple hidden @change="pickPlacePhotos" /></label>
      </div>
      <p class="hint small">You can also drop image files anywhere on this panel.</p>
      <button class="btn ghost danger" @click="removeSelected">Remove from day</button>
    </template>

    <!-- LEG -->
    <template v-else-if="leg">
      <h3><span class="mi" v-html="modeIcon(leg.mode, 18)"></span> {{ legStyles[leg.mode].label }}</h3>
      <p class="hint">{{ legFrom?.name }} → {{ legTo?.name }}</p>
      <label>Mode<select :value="leg.mode" @change="s.setLegMode(leg!.id, ($event.target as HTMLSelectElement).value as LegMode)">
        <option v-for="m in LEG_MODES" :key="m" :value="m">{{ legStyles[m].label }}</option></select></label>
      <label>Label<input v-model="leg.label" placeholder="JR Tokaido Line" /></label>
      <label>Note<input v-model="leg.note" placeholder="Departs 09:12" /></label>
      <div class="stats">
        <div><span>Distance</span><b>{{ formatDistance(leg.distanceM) }}</b></div>
        <div v-if="leg.durationS"><span>Duration</span><b>{{ formatDuration(leg.durationS) }}</b></div>
        <div v-if="leg.ascentM !== undefined"><span>Ascent</span><b>{{ leg.ascentM }} m</b></div>
        <div v-if="leg.descentM !== undefined"><span>Descent</span><b>{{ leg.descentM }} m</b></div>
      </div>
      <label>Distance badge override <small>(for the day badge)</small><input v-model="leg.distanceLabel" placeholder="10km" /></label>
      <p class="hint small">Path: <b>{{ leg.path.source }}</b>. Drag the white handles to reshape; double-click the line to add one; right-click a handle to remove it.</p>
      <div class="row wrap">
        <button class="btn small" @click="s.rerouteLeg(leg!.id)">Re-route</button>
        <button class="btn small ghost" @click="startDraw">Draw by hand</button>
        <button class="btn small ghost" @click="straighten">Straight line</button>
        <label class="btn small ghost file">Import GPX<input type="file" accept=".gpx" hidden @change="gpxForLeg" /></label>
      </div>
      <button class="btn ghost danger" @click="removeSelected">Remove leg</button>
    </template>

    <!-- DAY -->
    <template v-else-if="day">
      <h3>Day</h3>
      <label>Title<input v-model="day.title" placeholder="ODAWARA–HAKONE" /></label>
      <label>Date<input v-model="day.date" type="date" /></label>
      <label>Summary <small>(markdown bullets)</small><textarea v-model="day.summary" rows="7" placeholder="- Meet at the station&#10;- Ropeway over the valley"></textarea></label>
      <h4>Cover photo</h4>
      <div class="photos">
        <figure v-if="day.coverPhotoId"><img :src="photoSrc(day.coverPhotoId)" alt="" /><button @click="day.coverPhotoId = undefined">×</button></figure>
        <label class="drop">+ Choose<input type="file" accept="image/*" hidden @change="pickSingle($event, (id) => (day!.coverPhotoId = id))" /></label>
      </div>
      <button class="btn small" :disabled="s.routing > 0" @click="s.routeUnrouted(day!.id)">Route straight legs of this day</button>
      <button class="btn ghost danger" @click="deleteDay">Delete day</button>
    </template>

    <!-- TRIP -->
    <template v-else>
      <h3>Trip</h3>
      <label>Title<input v-model="s.trip!.title" /></label>
      <label>Folder / URL name<input v-model="s.trip!.slug" /></label>
      <label>Introduction <small>(markdown)</small><textarea v-model="s.trip!.intro" rows="6"></textarea></label>
      <div class="cols">
        <label>Button label<input :value="s.trip!.cta?.label" placeholder="View Quote" @input="s.trip!.cta = { label: ($event.target as HTMLInputElement).value, url: s.trip!.cta?.url ?? '' }" /></label>
        <label>Button link<input :value="s.trip!.cta?.url" placeholder="https://" @input="s.trip!.cta = { label: s.trip!.cta?.label ?? 'View Quote', url: ($event.target as HTMLInputElement).value }" /></label>
      </div>
      <h4>Routes</h4>
      <button class="btn small" :disabled="s.routing > 0" @click="s.routeUnrouted()">Route all straight legs</button>
      <h4>Hero photo</h4>
      <div class="photos">
        <figure v-if="s.trip!.heroPhotoId"><img :src="photoSrc(s.trip!.heroPhotoId)" alt="" /><button @click="s.trip!.heroPhotoId = undefined">×</button></figure>
        <label class="drop">+ Choose<input type="file" accept="image/*" hidden @change="pickSingle($event, (id) => (s.trip!.heroPhotoId = id))" /></label>
      </div>
      <p class="hint small">Passphrase protection is set when you export.</p>
    </template>
  </div>
</template>
