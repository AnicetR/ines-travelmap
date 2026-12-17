<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { generatePassphrase } from '@tms/shared'
import { api } from '../api'
import { useStudio } from '../store'

const emit = defineEmits<{ close: [] }>()
const s = useStudio()
const busy = ref(false)
const error = ref('')
const result = ref<{ folder: string; zipPath?: string; protected: boolean; photoCount: number } | null>(null)
const protect = ref(!!s.trip?.password)

function toggle() {
  if (!protect.value) s.trip!.password = undefined
  else if (!s.trip!.password) s.trip!.password = generatePassphrase()
}

async function run() {
  busy.value = true
  error.value = ''
  try {
    await s.flushSave()
    const r = await api.api.trips[':id'].export.$post({ param: { id: s.trip!.id }, json: { zip: true } })
    const body = (await r.json()) as any
    if (!r.ok || !body.ok) throw new Error(body.error ?? 'Export failed')
    result.value = body
  } catch (e) { error.value = (e as Error).message } finally { busy.value = false }
}

// ---------- publish to Cloudflare Pages ----------
interface Published { url: string; protected?: boolean; files?: number; uploaded?: number; dns?: string; status?: string; statusError?: string }
const zones = ref<{ id: string; name: string }[]>([])
const zoneId = ref('')
const subdomain = ref('')
const cfError = ref('')
const cfReady = ref(false)
const publishing = ref(false)
const published = ref<Published | null>(null)
const zone = computed(() => zones.value.find((z) => z.id === zoneId.value))
const hostname = computed(() => (zone.value && subdomain.value ? `${subdomain.value}.${zone.value.name}` : ''))
const validSub = computed(() => /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/.test(subdomain.value))

onMounted(async () => {
  try {
    const z = (await (await api.api.cloudflare.zones.$get()).json()) as { ok: boolean; error?: string; zones: { id: string; name: string }[] }
    if (!z.ok) { cfError.value = z.error ?? ''; return }
    zones.value = z.zones
    cfReady.value = true
    const last = (await (await api.api.trips[':id'].publish.$get({ param: { id: s.trip!.id } })).json()) as any
    const rec = last.record
    if (rec && z.zones.some((x) => x.id === rec.zoneId)) {
      zoneId.value = rec.zoneId
      subdomain.value = rec.subdomain
      published.value = { url: rec.url }
      void refreshStatus()
    } else {
      zoneId.value = z.zones[0]?.id ?? ''
      subdomain.value = s.trip!.slug.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    }
  } catch (e) { cfError.value = (e as Error).message }
})

async function refreshStatus() {
  const r = (await (await api.api.trips[':id'].publish.status.$get({ param: { id: s.trip!.id } })).json()) as any
  if (r.ok && r.domain && published.value) published.value = { ...published.value, status: r.domain.status, statusError: r.domain.error }
}

async function publish() {
  publishing.value = true
  cfError.value = ''
  try {
    await s.flushSave()
    const r = await api.api.trips[':id'].publish.$post({ param: { id: s.trip!.id }, json: { zoneId: zoneId.value, domain: zone.value!.name, subdomain: subdomain.value } })
    const body = (await r.json()) as any
    if (!r.ok || !body.ok) throw new Error(body.error ?? 'Publishing failed')
    published.value = { url: body.url, protected: body.protected, files: body.files, uploaded: body.uploaded, dns: body.dns, status: body.domain.status, statusError: body.domain.error }
  } catch (e) { cfError.value = (e as Error).message } finally { publishing.value = false }
}
const hasShell = !!window.tms
const reveal = (p: string) => window.tms?.revealInFolder(p)
</script>

<template>
  <div class="modal-back" @click.self="emit('close')">
    <div class="modal">
      <h3>Export “{{ s.trip!.title }}”</h3>
      <p class="hint">Creates a standalone website folder (and a zip) that you can upload anywhere. Routes are already saved, so the exported site never calls a routing service.</p>

      <label class="check"><input v-model="protect" type="checkbox" @change="toggle" /> Protect with a password</label>
      <template v-if="protect && s.trip!.password">
        <div class="row">
          <input v-model="s.trip!.password" class="grow mono" />
          <button class="btn ghost small" type="button" @click="s.trip!.password = generatePassphrase()">New</button>
        </div>
        <p class="hint">Visitors must enter it before the site shows the plan. This is a simple gate, not encryption: someone who knows the file addresses can still fetch the trip data and photos.</p>
      </template>

      <fieldset class="stats-opt">
        <legend>Show on the website, for each leg</legend>
        <label class="check"><input v-model="s.trip!.showStats.distance" type="checkbox" /> Distance <small>(and the day's walking distance)</small></label>
        <label class="check"><input v-model="s.trip!.showStats.duration" type="checkbox" /> Duration</label>
        <label class="check"><input v-model="s.trip!.showStats.elevation" type="checkbox" /> Elevation <small>(ascent, descent and the profile chart)</small></label>
        <p class="hint">Off by default. What you leave unticked is removed from the exported data, not only hidden.</p>
      </fieldset>

      <p v-if="error" class="err">{{ error }}</p>
      <div v-if="result" class="done">
        <p><b>Exported</b> {{ result.photoCount }} photo{{ result.photoCount === 1 ? '' : 's' }}{{ result.protected ? ', password protected' : '' }}.</p>
        <p class="mono small">{{ result.folder }}</p>
        <div class="row">
          <button v-if="hasShell" class="btn small" @click="reveal(result.folder)">Reveal in Finder</button>
        </div>
      </div>

      <h4>Publish to Cloudflare Pages</h4>
      <template v-if="cfReady">
        <div class="row">
          <input v-model="subdomain" class="grow mono" placeholder="subdomain" @input="subdomain = subdomain.toLowerCase()" />
          <span>.</span>
          <select v-model="zoneId" class="grow"><option v-for="z in zones" :key="z.id" :value="z.id">{{ z.name }}</option></select>
        </div>
        <p class="hint" v-if="hostname">Goes live at <b class="mono">https://{{ hostname }}</b>. The DNS record for it is created for you; an existing record is never overwritten.<template v-if="!s.trip!.password"> <b>This trip is not protected: anyone with the link can read it.</b></template></p>
        <div class="row end">
          <button class="btn" :disabled="publishing || !validSub || !zoneId" @click="publish">{{ publishing ? 'Publishing…' : published ? 'Publish again' : 'Publish' }}</button>
        </div>
      </template>
      <p v-else-if="!cfError" class="hint">Loading your Cloudflare domains…</p>
      <p v-if="cfError" class="err">{{ cfError }}</p>
      <div v-if="published" class="done">
        <p><b>{{ published.files ? 'Published' : 'Last published to' }}</b> <a :href="published.url" target="_blank" rel="noreferrer">{{ published.url }}</a></p>
        <p v-if="published.files" class="small">{{ published.files }} files, {{ published.uploaded }} new{{ published.protected ? ', password protected' : '' }}.</p>
        <p v-if="published.status" class="small">Domain status: <b>{{ published.status }}</b><template v-if="published.status !== 'active'"> (the certificate can take a few minutes) <a href="#" @click.prevent="refreshStatus">Check again</a></template><template v-if="published.statusError"> — {{ published.statusError }}</template></p>
      </div>

      <div class="row end">
        <button class="btn ghost" @click="emit('close')">Close</button>
        <button class="btn" :disabled="busy" @click="run">{{ busy ? 'Exporting…' : result ? 'Export again' : 'Export' }}</button>
      </div>
    </div>
  </div>
</template>
