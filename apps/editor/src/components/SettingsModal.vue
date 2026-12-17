<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue'
import { api, json } from '../api'
import { useStudio } from '../store'

defineEmits<{ close: [] }>()
const s = useStudio()
const form = reactive({
  geoapifyKey: '', orsKey: '', overpassUrl: '', photonUrl: '', osrmUrl: '', valhallaUrl: '',
  routerForCar: 'osrm', routerForWalk: 'valhalla', routerForHike: 'valhalla'
})
const has = reactive({ geoapify: false, ors: false })
const busy = ref(false)
const routers: [string, string][] = [['osrm', 'OSRM (free)'], ['valhalla', 'Valhalla (free)'], ['geoapify', 'Geoapify (key)'], ['ors', 'openrouteservice (key)']]

onMounted(async () => {
  const r = await json<any>(await api.api.settings.$get())
  Object.assign(form, { overpassUrl: r.overpassUrl, photonUrl: r.photonUrl, osrmUrl: r.osrmUrl, valhallaUrl: r.valhallaUrl, routerForCar: r.routerForCar, routerForWalk: r.routerForWalk, routerForHike: r.routerForHike })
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
      <p class="hint">Optional API keys are stored encrypted on this computer and never shown again. Leave a key empty to keep the saved one.</p>
      <p class="hint">Routing works without any key, using the free OpenStreetMap routers (OSRM and Valhalla, run by FOSSGIS). The app waits 1.5 s between their requests, so re-routing several legs takes a moment.</p>
      <div class="cols">
        <label>Car / taxi / bus<select v-model="form.routerForCar"><option v-for="o in routers" :key="o[0]" :value="o[0]">{{ o[1] }}</option></select></label>
        <label>Walk<select v-model="form.routerForWalk"><option v-for="o in routers" :key="o[0]" :value="o[0]">{{ o[1] }}</option></select></label>
        <label>Hike<select v-model="form.routerForHike"><option v-for="o in routers" :key="o[0]" :value="o[0]">{{ o[1] }}</option></select></label>
      </div>
      <label>OSRM server<input v-model="form.osrmUrl" /></label>
      <label>Valhalla server<input v-model="form.valhallaUrl" /></label>
      <h4>Optional keys</h4>
      <label>Geoapify API key <small v-if="has.geoapify" class="ok">saved</small>
        <input v-model="form.geoapifyKey" type="password" autocomplete="off" placeholder="Only needed if you pick Geoapify above" />
      </label>
      <label>openrouteservice API key <small v-if="has.ors" class="ok">saved</small>
        <input v-model="form.orsKey" type="password" autocomplete="off" placeholder="Only needed if you pick openrouteservice above" />
      </label>
      <label>Overpass server<input v-model="form.overpassUrl" /></label>
      <label>Photon server<input v-model="form.photonUrl" /></label>
      <div class="row end">
        <button type="button" class="btn ghost" @click="$emit('close')">Cancel</button>
        <button class="btn" :disabled="busy">Save</button>
      </div>
    </form>
  </div>
</template>
