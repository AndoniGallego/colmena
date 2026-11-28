<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Cambios } from '../api/cambiosApi'
import { plural } from '../lib/formato'
import Icon from './Icon.vue'
import InlineAlert from './InlineAlert.vue'
import SegControl from './SegControl.vue'

type Vista = 'todo' | 'sin_commitear' | 'commits'

const props = defineProps<{ data: Cambios; alcance: string; loading: boolean; nuevos: boolean; conMr: boolean }>()
const emit = defineEmits<{ actualizar: []; alcance: [a: string]; base: []; mr: [] }>()

const verCommits = ref(false)
const vista = computed<Vista>(() => (props.alcance.startsWith('commit:') ? 'commits' : props.alcance === 'sin_commitear' ? 'sin_commitear' : 'todo'))
const opciones = computed(() => [
  { value: 'todo' as Vista, label: 'Todo', disabled: !props.data.base },
  { value: 'sin_commitear' as Vista, label: 'Sin commitear' },
  { value: 'commits' as Vista, label: 'Commits', disabled: !props.data.commits.length },
])
const commitSha = computed(() => (props.alcance.startsWith('commit:') ? props.alcance.slice('commit:'.length) : ''))
const commitActual = computed(() => props.data.commits.find((c) => commitSha.value && c.sha.startsWith(commitSha.value.slice(0, 7))))

watch(() => props.alcance, () => (verCommits.value = false))

function elegirVista(v: Vista) {
  if (v === 'commits') verCommits.value = !verCommits.value
  else emit('alcance', v)
}

function elegirCommit(sha: string) {
  verCommits.value = false
  emit('alcance', `commit:${sha}`)
}
</script>

<template>
  <header class="top">
    <div class="linea">
      <Icon name="branch" :size="14" />
      <span class="rama mono" :title="data.rama">{{ data.rama || 'HEAD suelto' }}</span>
      <template v-if="data.base_candidatas.length || data.base">
        <span class="sobre">sobre</span>
        <button type="button" class="base hit mono" data-test="base" aria-haspopup="dialog" @click="emit('base')">
          <span class="base-txt">{{ data.base || 'elegir base' }}</span><Icon name="chevron" :size="11" class="abajo" />
        </button>
      </template>
      <span class="grow" />
      <button v-if="conMr" type="button" class="chip hit" data-test="ver-mr" @click="emit('mr')">Ver MR</button>
      <button type="button" class="chip hit" data-test="actualizar" aria-label="Actualizar" :disabled="loading" :aria-busy="loading" @click="emit('actualizar')">
        <Icon name="refresh" :size="13" /><span class="solo-ancho">Actualizar</span>
      </button>
    </div>

    <SegControl :model-value="vista" :options="opciones" label="Qué cambios ver" class="seg-alc" data-test="alcance" @update:model-value="elegirVista" />

    <p v-if="commitSha" class="linea commit" data-test="commit-actual">
      <span class="mono sha">Commit {{ commitSha.slice(0, 7) }}</span>
      <span v-if="commitActual" class="tit">· {{ commitActual.titulo }}</span>
    </p>
    <div v-else class="linea sub">
      <span v-if="data.commits_total" class="mudo">{{ plural(data.commits_total, 'commit', 'commits') }}</span>
      <span v-else class="mudo">sin commits propios</span>
      <span v-if="data.sin_guardar" class="mudo">sin guardar: {{ plural(data.sin_guardar, 'archivo', 'archivos') }}</span>
    </div>

    <ul v-if="verCommits" class="commits" data-test="commits">
      <li v-for="c in data.commits" :key="c.sha">
        <button type="button" class="commit-btn" data-test="commit" @click="elegirCommit(c.sha)">
          <span class="sha mono">{{ c.sha.slice(0, 7) }}</span><span class="tit">{{ c.titulo }}</span>
        </button>
      </li>
      <li v-if="data.commits_total > data.commits.length" class="mudo mas">y {{ data.commits_total - data.commits.length }} más</li>
    </ul>

    <InlineAlert v-if="data.aviso" tone="warn">{{ data.aviso }}</InlineAlert>
    <p v-if="nuevos" class="nuevos" role="status" data-test="nuevos">
      <i class="punto" aria-hidden="true" />Hay cambios nuevos ·
      <button type="button" class="link hit" data-test="actualizar-nuevos" @click="emit('actualizar')">Actualizar</button>
    </p>
  </header>
</template>

<style scoped>
.top { flex: none; padding: 10px var(--gutter) 8px; border-bottom: 1px solid var(--line); display: flex; flex-direction: column; gap: 8px; }
.linea { display: flex; align-items: center; gap: 8px; min-width: 0; margin: 0; font-size: 13px; color: var(--text-2); }
.linea.sub { font-size: var(--t-md); gap: 14px; }
.grow { flex: 1; }
.rama { color: var(--text); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
.sobre, .mudo { color: var(--text-4); }
.sobre { flex: none; }
.base { flex: none; display: inline-flex; align-items: center; gap: 4px; min-width: 0; max-width: 40%; padding: 0 2px; color: var(--text-2); font-weight: 600; touch-action: manipulation; }
.base-txt { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.abajo { flex: none; rotate: 90deg; }
.chip { flex: none; display: inline-flex; align-items: center; gap: 5px; height: 28px; padding: 0 10px; border-radius: var(--r-sm); font-size: 12px; font-weight: 600; color: var(--text-2); box-shadow: var(--sombra-aro-2); touch-action: manipulation; }
.chip:disabled { opacity: 0.55; cursor: not-allowed; }
.seg-alc { width: 100%; max-width: 420px; }
.commit .sha { color: var(--text); font-weight: 600; flex: none; }
.tit { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.commits { list-style: none; margin: 0; padding: 0; max-height: 30vh; overflow: auto; overscroll-behavior: contain; display: flex; flex-direction: column; }
.commit-btn { width: 100%; display: flex; gap: 8px; align-items: center; min-height: 44px; padding: 0 4px; text-align: left; font-size: var(--t-md); color: var(--text-2); touch-action: manipulation; }
.commit-btn .sha { flex: none; color: var(--text-4); }
.mas { padding: 6px 4px; font-size: var(--t-md); }
.nuevos { display: flex; align-items: center; gap: 6px; margin: 0; font-size: 13px; color: var(--text-2); }
.punto { width: 7px; height: 7px; border-radius: var(--r-circulo); background: var(--accent); }
.link { color: var(--accent); font-weight: 600; }
@media (pointer: coarse) {
  .chip { height: 36px; }
  .solo-ancho { display: none; }
}
@media (hover: hover) and (pointer: fine) {
  .chip:hover:not(:disabled) { color: var(--text); background: var(--accent-soft); }
  .commit-btn:hover { background: var(--surface-2); }
  .base:hover { color: var(--text); }
}
</style>
