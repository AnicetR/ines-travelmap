<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { api, json } from '../api'
import { useStudio } from '../store'

defineEmits<{ close: [] }>()
const s = useStudio()
const form = reactive({
  geoapifyKey: '', orsKey: '', overpassUrl: '', photonUrl: '',
  routerForCar: 'geoapify', routerForWalk: 'geoapify', routerForHike: 'ors'
})
const has = reactive({ geoapify: false, ors: false })
const busy = ref(false)

onMounted(async () => {
  const r = await json<any>(await api.api.settings.$get())
  Object.assign(form, { overpassUrl: r.overpassUrl, photonUrl: r.photonUrl, routerForCar: r.routerForCar, routerForWalk: r.routerForWalk, routerForHike: r.routerForHike })
  has.geoapify = r.hasGeoapifyKey
  has.ors = r.hasOrsKey
})

async function save(close: () => void) {
  busy.value = true
  await api.api.settings.$put({ json: { ...form } as any })
  busy.value = false
  s.say('Settings saved')
  close()
}
</script>

<template>
  <div class="modal-back" @click.self="$emit('close')">
    <form class="modal" @submit.prevent="save(() => $emit('close'))">
      <h3>Settings</h3>
      <p class="hint">API keys are stored encrypted on this computer and never shown again. Leave a key empty to keep the saved one.</p>
      <label>Geoapify API key <small v-if="has.geoapify" class="ok">saved</small>
        <input v-model="form.geoapifyKey" type="password" autocomplete="off" placeholder="Used for car, taxi, walk and hike routing" />
      </label>
      <label>openrouteservice API key <small v-if="has.ors" class="ok">saved</small>
        <input v-model="form.orsKey" type="password" autocomplete="off" placeholder="Backup router, and hiking with elevation" />
      </label>
      <div class="cols">
        <label>Car / taxi / bus<select v-model="form.routerForCar"><option value="geoapify">Geoapify</option><option value="ors">openrouteservice</option></select></label>
        <label>Walk<select v-model="form.routerForWalk"><option value="geoapify">Geoapify</option><option value="ors">openrouteservice</option></select></label>
        <label>Hike<select v-model="form.routerForHike"><option value="geoapify">Geoapify</option><option value="ors">openrouteservice</option></select></label>
      </div>
      <label>Overpass server<input v-model="form.overpassUrl" /></label>
      <label>Photon server<input v-model="form.photonUrl" /></label>
      <div class="row end">
        <button type="button" class="btn ghost" @click="$emit('close')">Cancel</button>
        <button class="btn" :disabled="busy">Save</button>
      </div>
    </form>
  </div>
</template>
