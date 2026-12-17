<script setup lang="ts">
import { onMounted } from 'vue'
import { useStudio } from './store'
import { useUi } from './ui'
import TripList from './views/TripList.vue'
import TripEditor from './views/TripEditor.vue'
import SettingsModal from './components/SettingsModal.vue'

const s = useStudio()
const ui = useUi()
onMounted(() => s.refreshTrips())
</script>

<template>
  <TripEditor v-if="s.trip" />
  <TripList v-else />
  <SettingsModal v-if="ui.showSettings" @close="ui.showSettings = false" />
  <Transition name="fade">
    <div v-if="s.toast" class="toast" :class="s.toast.kind" role="status">{{ s.toast.text }}</div>
  </Transition>
</template>
