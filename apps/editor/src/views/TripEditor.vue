<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import { useStudio } from '../store'
import { useUi } from '../ui'
import { previewSrc } from '../api'
import Outline from '../components/Outline.vue'
import NearbyPanel from '../components/NearbyPanel.vue'
import EditorMap from '../components/EditorMap.vue'
import Inspector from '../components/Inspector.vue'
import ExportDialog from '../components/ExportDialog.vue'

const s = useStudio()
const ui = useUi()

function key(e: KeyboardEvent) {
  const mod = e.metaKey || e.ctrlKey
  const tag = (e.target as HTMLElement).tagName
  if (!mod || tag === 'INPUT' || tag === 'TEXTAREA') return
  if (e.key === 'z' && !e.shiftKey) { e.preventDefault(); s.undo() }
  else if ((e.key === 'z' && e.shiftKey) || e.key === 'y') { e.preventDefault(); s.redo() }
}
onMounted(() => window.addEventListener('keydown', key))
onBeforeUnmount(() => window.removeEventListener('keydown', key))

async function showPreview() { await s.flushSave(); ui.view = 'preview' }
</script>

<template>
  <div v-if="s.trip" class="studio">
    <header class="topbar">
      <button class="btn ghost small" @click="s.closeTrip()">← Trips</button>
      <h2 class="trip-title">{{ s.trip.title }}</h2>
      <span class="save" :class="s.saveState">{{ s.saveState === 'saved' ? 'Saved' : s.saveState === 'saving' ? 'Saving…' : 'Save failed' }}</span>
      <span v-if="s.routing" class="save">Routing…</span>
      <div class="spacer"></div>
      <button class="btn ghost small" :disabled="!s.canUndo" title="Undo (⌘Z)" @click="s.undo()">Undo</button>
      <button class="btn ghost small" :disabled="!s.canRedo" title="Redo (⇧⌘Z)" @click="s.redo()">Redo</button>
      <div class="seg">
        <button :class="{ on: ui.view === 'edit' }" @click="ui.view = 'edit'">Edit</button>
        <button :class="{ on: ui.view === 'preview' }" @click="showPreview">Preview</button>
      </div>
      <button class="btn small" @click="ui.showExport = true">Export</button>
      <button class="btn ghost small" @click="ui.showSettings = true">Settings</button>
    </header>

    <div v-show="ui.view === 'edit'" class="panes">
      <aside class="left">
        <div class="tabs">
          <button :class="{ on: ui.leftTab === 'outline' }" @click="ui.leftTab = 'outline'">Outline</button>
          <button :class="{ on: ui.leftTab === 'nearby' }" @click="ui.leftTab = 'nearby'">Nearby</button>
        </div>
        <Outline v-show="ui.leftTab === 'outline'" />
        <NearbyPanel v-show="ui.leftTab === 'nearby'" />
      </aside>
      <EditorMap class="center" />
      <aside class="right"><Inspector /></aside>
    </div>

    <iframe v-if="ui.view === 'preview'" class="preview" :src="previewSrc(s.trip.id)" title="Client preview"></iframe>
    <ExportDialog v-if="ui.showExport" @close="ui.showExport = false" />
  </div>
</template>
