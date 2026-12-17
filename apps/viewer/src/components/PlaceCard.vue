<script setup lang="ts">
import { computed } from 'vue'
import { googleMapsUrl, kindColors, kindLabels, type Place } from '@tms/shared'
import { photoUrl } from '../state'
import { md } from '../md'

const props = defineProps<{ place: Place }>()
defineEmits<{ close: [] }>()

const maps = computed(() => props.place.googleMapsUrl || googleMapsUrl(props.place.name))
const html = computed(() => md(props.place.description))
const web = computed(() => props.place.website?.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))
</script>

<template>
  <article class="card-pop">
    <button class="close" aria-label="Close" @click="$emit('close')">×</button>
    <div v-if="place.photoIds.length" class="photos">
      <img v-for="p in place.photoIds" :key="p" :src="photoUrl(p)" :alt="place.name" loading="lazy" />
    </div>
    <div class="body">
      <p class="kind" :style="{ color: kindColors[place.kind] }">
        <span class="dot" :style="{ background: kindColors[place.kind] }"></span>{{ kindLabels[place.kind] }}
      </p>
      <h3>{{ place.name }}</h3>
      <p v-if="place.nameLocal" class="local-name" lang="ja">{{ place.nameLocal }}</p>
      <p v-if="place.highlight" class="highlight">{{ place.highlight }}</p>
      <div v-if="html" class="prose" v-html="html"></div>
      <p v-if="place.address" class="meta">{{ place.address }}</p>
      <div class="actions">
        <a class="btn" :href="maps" target="_blank" rel="noopener">Open in Google Maps</a>
        <a v-if="place.website" class="btn ghost" :href="place.website" target="_blank" rel="noopener">{{ web }}</a>
        <a v-if="place.phone" class="btn ghost" :href="`tel:${place.phone.replace(/\s/g, '')}`">{{ place.phone }}</a>
      </div>
    </div>
  </article>
</template>
