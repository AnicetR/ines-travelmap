<script setup lang="ts">
import { computed } from 'vue'
import { dayWalkingLabel, formatDistance, kindColors, legStyles, modeIcon, type Day } from '@tms/shared'
import { photoUrl, state } from '../state'
import { md } from '../md'

const props = defineProps<{ day: Day; index: number }>()
const emit = defineEmits<{ select: [item: { type: 'place' | 'leg'; id: string }] }>()

const showDistance = computed(() => !!state.trip?.showStats.distance)
const walking = computed(() => (showDistance.value ? dayWalkingLabel(props.day) : ''))
const html = computed(() => md(props.day.summary))
const active = computed(() => state.activeDay === props.index)
const dateLabel = computed(() => {
  if (!props.day.date) return ''
  const d = new Date(props.day.date + 'T00:00:00')
  return isNaN(d.getTime()) ? props.day.date : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long' })
})
</script>

<template>
  <section :id="`day-${index + 1}`" class="day-card" :class="{ active }" :data-day="index">
    <header>
      <span class="num">{{ index + 1 }}</span>
      <div class="head">
        <h2>{{ day.title }}</h2>
        <p v-if="dateLabel" class="date">{{ dateLabel }}</p>
      </div>
    </header>
    <p v-if="walking" class="badge">Walking distance: {{ walking }}</p>
    <div class="prose bullets" v-html="html"></div>
    <img v-if="day.coverPhotoId" class="cover" :src="photoUrl(day.coverPhotoId)" :alt="day.title" loading="lazy" />
    <ol class="stops">
      <template v-for="it in day.items" :key="it.type === 'place' ? it.place.id : it.leg.id">
        <li v-if="it.type === 'place'" :class="{ marker: it.place.independent }">
          <button @click="emit('select', { type: 'place', id: it.place.id })">
            <span class="dot" :class="{ ring: it.place.independent }" :style="{ background: kindColors[it.place.kind], color: kindColors[it.place.kind] }"></span>
            <span class="t">{{ it.place.name }}<span v-if="it.place.nameLocal" class="local" lang="ja">{{ it.place.nameLocal }}</span></span>
          </button>
        </li>
        <li v-else class="leg-row">
          <button @click="emit('select', { type: 'leg', id: it.leg.id })">
            <span class="line" :style="{ borderColor: legStyles[it.leg.mode].color }"></span>
            <span class="t">
              <span class="mi" v-html="modeIcon(it.leg.mode, 14)"></span> {{ it.leg.label || legStyles[it.leg.mode].label }}
              <em v-if="showDistance">· {{ it.leg.distanceLabel || formatDistance(it.leg.distanceM) }}</em>
            </span>
          </button>
        </li>
      </template>
    </ol>
  </section>
</template>
