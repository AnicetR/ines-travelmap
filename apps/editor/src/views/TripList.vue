<script setup lang="ts">
import { ref } from 'vue'
import { useStudio } from '../store'
import { useUi } from '../ui'
import { downloadTripArchive, importTripArchive, photoSrc } from '../api'

const s = useStudio()
const ui = useUi()
const title = ref('')
const creating = ref(false)
const fileInput = ref<HTMLInputElement>()
const notice = ref<{ kind: 'ok' | 'error'; text: string } | null>(null)
const busy = ref(false)

async function saveZip(id: string) {
  busy.value = true
  notice.value = null
  try {
    const name = await downloadTripArchive(id)
    notice.value = { kind: 'ok', text: `Saved ${name}. Copy it to the other computer and use "Import zip" there.` }
  } catch (e) {
    notice.value = { kind: 'error', text: (e as Error).message }
  } finally { busy.value = false }
}
async function importZip(ev: Event) {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = '' // so choosing the same file again still fires
  if (!file) return
  busy.value = true
  notice.value = null
  try {
    const r = await importTripArchive(file)
    await s.refreshTrips()
    notice.value = { kind: 'ok', text: r.copied ? `"${r.title}" was already here, so the import is a separate copy.` : `Imported "${r.title}" with ${r.photoCount} photo${r.photoCount === 1 ? '' : 's'}.` }
  } catch (e) {
    notice.value = { kind: 'error', text: (e as Error).message }
  } finally { busy.value = false }
}

async function create() {
  if (!title.value.trim()) return
  const id = await s.createTrip(title.value.trim())
  title.value = ''
  creating.value = false
  await s.openTrip(id)
}
async function open(id: string, exportNow = false) {
  await s.openTrip(id)
  if (exportNow) ui.showExport = true
}
async function del(id: string, name: string) {
  if (confirm(`Delete "${name}"? This cannot be undone.`)) await s.deleteTrip(id)
}
const when = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
</script>

<template>
  <div class="list-page">
    <header class="list-head">
      <div>
        <p class="eyebrow">Trip Map Studio</p>
        <h1>Your trips</h1>
      </div>
      <div class="row">
        <button class="btn ghost" @click="ui.showSettings = true">Settings</button>
        <button class="btn ghost" :disabled="busy" title="Import a trip saved as a zip from another computer" @click="fileInput?.click()">Import zip</button>
        <input ref="fileInput" type="file" accept=".zip,application/zip" hidden @change="importZip" />
        <button class="btn" @click="creating = true">New trip</button>
      </div>
    </header>

    <form v-if="creating" class="new-trip" @submit.prevent="create">
      <input v-model="title" placeholder="Trip title, e.g. 100 Views of Mount Fuji" autofocus />
      <button class="btn" :disabled="!title.trim()">Create</button>
      <button type="button" class="btn ghost" @click="creating = false">Cancel</button>
    </form>

    <p v-if="notice" class="notice" :class="notice.kind" role="status">{{ notice.text }}</p>

    <p v-if="!s.trips.length && !creating" class="empty">No trips yet. Create your first one to start placing days on the map.</p>

    <div class="grid">
      <article v-for="t in s.trips" :key="t.id" class="trip-card">
        <button class="thumb" :style="t.heroPhotoId ? { backgroundImage: `url(${photoSrc(t.heroPhotoId)})` } : {}" @click="open(t.id)">
          <span v-if="!t.heroPhotoId" class="ph">{{ t.title.slice(0, 1) }}</span>
        </button>
        <div class="info">
          <h3>{{ t.title }}</h3>
          <p class="meta">{{ t.dayCount }} days · {{ t.placeCount }} places · edited {{ when(t.updatedAt) }}</p>
          <div class="row">
            <button class="btn small" @click="open(t.id)">Open</button>
            <button class="btn small ghost" @click="s.duplicateTrip(t.id)">Duplicate</button>
            <button class="btn small ghost" @click="open(t.id, true)">Export</button>
            <button class="btn small ghost" :disabled="busy" title="Save this trip and its photos as a zip to open on another computer" @click="saveZip(t.id)">Save as zip</button>
            <button class="btn small ghost danger" @click="del(t.id, t.title)">Delete</button>
          </div>
        </div>
      </article>
    </div>
  </div>
</template>
