<script setup lang="ts">
import { ref } from 'vue'
import { attachmentLabel, kindFromId, posterSrc, uploadSrc } from '../lib/attachments'
import { t } from '../i18n'
import Icon from './Icon.vue'

withDefaults(defineProps<{ ids: string[]; images?: number; solo?: boolean }>(), { images: 0, solo: false })
const broken = ref<Record<string, boolean>>({})
const playing = ref<Record<string, boolean>>({})
</script>

<template>
  <ul class="files" :class="{ solo }">
    <li v-for="id in ids" :key="id">
      <video
        v-if="kindFromId(id) === 'video' && playing[id]"
        class="player"
        :src="uploadSrc(id)"
        :poster="posterSrc(id)"
        controls
        autoplay
        playsinline
        preload="metadata"
      />
      <button
        v-else-if="kindFromId(id) === 'video'"
        type="button"
        class="vid"
        :class="{ bare: broken[id] }"
        :aria-label="t('chat.reproducirVideo', { nombre: attachmentLabel(id) })"
        @click="playing[id] = true"
      >
        <img v-if="!broken[id]" :src="posterSrc(id)" alt="" loading="lazy" @error="broken[id] = true" />
        <span v-else class="vid-name"><Icon name="film" :size="15" /> <span>{{ attachmentLabel(id) }}</span></span>
        <span class="play"><Icon name="play" :size="14" /></span>
      </button>
      <a
        v-else-if="kindFromId(id) === 'image' && !broken[id]"
        class="shot"
        :href="uploadSrc(id)"
        target="_blank"
        rel="noopener noreferrer"
        :title="attachmentLabel(id)"
      >
        <img :src="uploadSrc(id)" :alt="attachmentLabel(id)" loading="lazy" @error="broken[id] = true" />
      </a>
      <a v-else class="doc" :href="uploadSrc(id)" target="_blank" rel="noopener noreferrer">
        <Icon :name="kindFromId(id) === 'image' ? 'image' : kindFromId(id) === 'video' ? 'film' : 'doc'" :size="15" />
        <span>{{ attachmentLabel(id) }}</span>
      </a>
    </li>
    <li v-for="n in images" :key="`i${n}`" class="doc inline">
      <Icon name="image" :size="15" /> <span>{{ t('chat.imagenAdjunta') }}</span>
    </li>
  </ul>
</template>

<style scoped>
.files {
  list-style: none;
  margin: 0 0 8px;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.files.solo {
  margin: 0;
}
.shot {
  display: block;
  width: 132px;
  height: 100px;
  border-radius: var(--r-md);
  overflow: hidden;
  box-shadow: var(--sombra-borde-2);
  background: var(--surface);
  transition: scale 0.35s var(--spring), box-shadow 0.25s;
}
.shot:hover {
  scale: 1.03;
  box-shadow: 0 0 0 1px var(--accent-line), 0 10px 24px -12px var(--accent);
}
.shot img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  outline: 1px solid var(--img-outline);
  outline-offset: -1px;
}
.vid {
  position: relative;
  display: grid;
  place-items: center;
  width: 132px;
  height: 100px;
  padding: 0;
  border: 0;
  border-radius: var(--r-md);
  overflow: hidden;
  color: var(--text);
  background: var(--surface);
  box-shadow: var(--sombra-borde-2);
  cursor: pointer;
  touch-action: manipulation;
  transition: scale 0.35s var(--spring), box-shadow 0.25s;
}
.vid.bare {
  width: auto;
  max-width: 220px;
  height: 30px;
  padding: 0 34px 0 10px;
  box-shadow: var(--sombra-aro);
}
.vid img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  outline: 1px solid var(--img-outline);
  outline-offset: -1px;
}
.vid-name {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  font-size: var(--t-md);
  color: var(--text-2);
}
.vid-name span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.play {
  position: relative;
  width: 36px;
  height: 36px;
  border-radius: var(--r-circulo);
  display: grid;
  place-items: center;
  padding-left: 2px;
  color: var(--text);
  background: color-mix(in srgb, var(--bg) 62%, transparent);
  -webkit-backdrop-filter: blur(6px);
  backdrop-filter: blur(6px);
  box-shadow: var(--sombra-aro-2);
  transition: scale 0.2s var(--ease-out);
}
.vid.bare .play {
  position: absolute;
  right: 4px;
  width: 22px;
  height: 22px;
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
}
.vid:active { scale: var(--press-scale); }
.vid:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
@media (hover: hover) and (pointer: fine) {
  .vid:hover {
    scale: 1.03;
    box-shadow: 0 0 0 1px var(--accent-line), 0 10px 24px -12px var(--accent);
  }
  .vid:hover .play { scale: 1.08; }
}
.player {
  display: block;
  width: min(360px, 100%);
  max-height: 60dvh;
  border-radius: var(--r-md);
  background: #000;
  box-shadow: var(--sombra-borde-2);
}
.doc {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 220px;
  height: 30px;
  padding: 0 10px;
  border-radius: var(--r-md);
  font-size: var(--t-md);
  color: var(--text-2);
  background: var(--surface);
  box-shadow: var(--sombra-aro);
}
.doc span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
