<script setup lang="ts">
import { ref } from 'vue'
import type { EncryptedBlob, Trip } from '@tms/shared'
import { unlock } from '../loader'

const props = defineProps<{ blob: EncryptedBlob }>()
const emit = defineEmits<{ unlocked: [trip: Trip] }>()

const pw = ref('')
const remember = ref(true)
const busy = ref(false)
const error = ref('')

async function submit() {
  if (!pw.value) return
  busy.value = true
  error.value = ''
  const trip = await unlock(props.blob, pw.value.trim(), remember.value)
  busy.value = false
  if (trip) emit('unlocked', trip)
  else error.value = 'That passphrase is not right. Please try again.'
}
</script>

<template>
  <main class="gate">
    <form class="gate-card" @submit.prevent="submit">
      <p class="eyebrow">Private itinerary</p>
      <h1>Welcome</h1>
      <p class="lead">Enter the passphrase you were sent to open your trip map.</p>
      <input v-model="pw" type="password" autocomplete="current-password" placeholder="Passphrase" autofocus />
      <label class="check"><input v-model="remember" type="checkbox" /> Remember on this device</label>
      <p v-if="error" class="err" role="alert">{{ error }}</p>
      <button class="pill" :disabled="busy || !pw">{{ busy ? 'Opening…' : 'Open trip' }}</button>
    </form>
  </main>
</template>
