<script setup lang="ts">
import { computed } from 'vue'
import { formatDistance, formatDuration, legStyles, modeIcon, type Leg, type Place, type Coord } from '@tms/shared'
import ElevationChart from './ElevationChart.vue'
import { state } from '../state'

const props = defineProps<{ leg: Leg; from?: Place; to?: Place }>()
defineEmits<{ close: [] }>()

const style = computed(() => legStyles[props.leg.mode])
const show = computed(() => state.trip?.showStats ?? { distance: false, duration: false, elevation: false })
const hasElevation = computed(() => show.value.elevation && props.leg.mode === 'hike' && props.leg.path.coords.some((c) => c[2] !== undefined))
const anyStat = computed(() => show.value.distance || (show.value.duration && !!props.leg.durationS) || (show.value.elevation && (props.leg.ascentM !== undefined || props.leg.descentM !== undefined)))
</script>

<template>
  <article class="card-pop leg">
    <button class="close" aria-label="Close" @click="$emit('close')">×</button>
    <div class="body">
      <p class="kind" :style="{ color: style.color }">
        <span class="mi" v-html="modeIcon(leg.mode, 16)"></span>{{ style.label }}
      </p>
      <h3>{{ leg.label || `${from?.name ?? ''} → ${to?.name ?? ''}` }}</h3>
      <p v-if="leg.label && from && to" class="meta">{{ from.name }} → {{ to.name }}</p>
      <dl v-if="anyStat" class="stats">
        <div v-if="show.distance"><dt>Distance</dt><dd>{{ leg.distanceLabel || formatDistance(leg.distanceM) }}</dd></div>
        <div v-if="show.duration && leg.durationS"><dt>Duration</dt><dd>{{ formatDuration(leg.durationS) }}</dd></div>
        <div v-if="show.elevation && leg.ascentM !== undefined"><dt>Ascent</dt><dd>{{ leg.ascentM }} m</dd></div>
        <div v-if="show.elevation && leg.descentM !== undefined"><dt>Descent</dt><dd>{{ leg.descentM }} m</dd></div>
      </dl>
      <p v-if="leg.note" class="note">{{ leg.note }}</p>
      <ElevationChart v-if="hasElevation" :coords="(leg.path.coords as Coord[])" />
    </div>
  </article>
</template>
