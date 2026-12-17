<script setup lang="ts">
import { ref } from 'vue'
import { generatePassphrase } from '@tms/shared'
import { api } from '../api'
import { useStudio } from '../store'

const emit = defineEmits<{ close: [] }>()
const s = useStudio()
const busy = ref(false)
const error = ref('')
const result = ref<{ folder: string; zipPath?: string; encrypted: boolean; photoCount: number } | null>(null)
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
const hasShell = !!window.tms
const reveal = (p: string) => window.tms?.revealInFolder(p)
</script>

<template>
  <div class="modal-back" @click.self="emit('close')">
    <div class="modal">
      <h3>Export “{{ s.trip!.title }}”</h3>
      <p class="hint">Creates a standalone website folder (and a zip) that you can upload anywhere. Routes are already saved, so the exported site never calls a routing service.</p>

      <label class="check"><input v-model="protect" type="checkbox" @change="toggle" /> Protect with a passphrase</label>
      <template v-if="protect && s.trip!.password">
        <div class="row">
          <input v-model="s.trip!.password" class="grow mono" />
          <button class="btn ghost small" type="button" @click="s.trip!.password = generatePassphrase()">New</button>
        </div>
        <p class="hint">The trip text is encrypted in the browser. <b>Photos are not encrypted</b>: they have random file names, but anyone with a direct photo link can open it.</p>
      </template>

      <p v-if="error" class="err">{{ error }}</p>
      <div v-if="result" class="done">
        <p><b>Exported</b> {{ result.photoCount }} photo{{ result.photoCount === 1 ? '' : 's' }}{{ result.encrypted ? ', encrypted' : '' }}.</p>
        <p class="mono small">{{ result.folder }}</p>
        <div class="row">
          <button v-if="hasShell" class="btn small" @click="reveal(result.folder)">Reveal in Finder</button>
        </div>
      </div>
      <div class="row end">
        <button class="btn ghost" @click="emit('close')">Close</button>
        <button class="btn" :disabled="busy" @click="run">{{ busy ? 'Exporting…' : result ? 'Export again' : 'Export' }}</button>
      </div>
    </div>
  </div>
</template>
