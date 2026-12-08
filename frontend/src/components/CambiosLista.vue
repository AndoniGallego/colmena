<script setup lang="ts">
import { computed, ref } from 'vue'
import type { CambioArchivo } from '../api/cambiosApi'
import { t } from '../i18n'
import Icon from './Icon.vue'

const props = defineProps<{ archivos: CambioArchivo[]; sel: string; total: number }>()
const emit = defineEmits<{ elegir: [path: string] }>()

const verGenerados = ref(false)
const propios = computed(() => props.archivos.filter((a) => !a.generado))
const generados = computed(() => props.archivos.filter((a) => a.generado))
const resto = computed(() => Math.max(0, props.total - props.archivos.length))

/** Se recorta al principio: el nombre del archivo queda siempre a la vista. */
function partes(path: string): [string, string] {
  const i = path.lastIndexOf('/')
  return i < 0 ? ['', path] : [path.slice(0, i + 1), path.slice(i + 1)]
}
</script>

<template>
  <ul class="lista" :aria-label="t('cambios.lista.aria')">
    <template v-for="grupo in [propios, verGenerados ? generados : []]" :key="grupo === propios ? 'p' : 'g'">
      <li v-for="a in grupo" :key="a.path">
        <button
          type="button"
          class="arch"
          data-test="archivo"
          :class="{ on: a.path === sel }"
          :aria-current="a.path === sel ? 'true' : undefined"
          :title="a.viejo ? `${a.viejo} → ${a.path}` : a.path"
          @click="emit('elegir', a.path)"
        >
          <i class="kind" :class="a.estado">{{ a.estado }}</i>
          <span class="ruta mono">
            <span v-if="a.viejo" class="dir"><bdi>{{ a.viejo }} → </bdi></span>
            <span class="dir"><bdi>{{ partes(a.path)[0] }}</bdi></span><span class="nombre">{{ partes(a.path)[1] }}</span>
          </span>
          <span v-if="a.submodulo" class="n mono sub">{{ a.submodulo }}</span>
          <template v-else>
            <span v-if="a.adds" class="n add mono">+{{ a.adds }}</span>
            <span v-if="a.dels" class="n del mono">−{{ a.dels }}</span>
          </template>
        </button>
      </li>
      <li v-if="grupo === propios && generados.length" :key="'gen'">
        <button type="button" class="gen hit" data-test="generados" :aria-expanded="verGenerados" @click="verGenerados = !verGenerados">
          <Icon name="chevron" :size="12" class="chev" :class="{ rot: verGenerados }" />
          {{ t('cambios.lista.generados', { n: generados.length }) }}
        </button>
      </li>
    </template>
    <li v-if="resto" class="mas" data-test="mas">{{ t('cambios.lista.yMas', { n: resto }) }}</li>
  </ul>
</template>

<style scoped>
.lista { list-style: none; margin: 0; padding: 6px 0; overflow-y: auto; overscroll-behavior: contain; min-height: 0; flex: 1; }
.arch { width: 100%; display: flex; align-items: center; gap: 8px; padding: 8px var(--gutter); min-height: 44px; text-align: left; font-size: var(--t-md); color: var(--text-2); touch-action: manipulation; }
.arch.on { background: var(--accent-soft); color: var(--text); }
.ruta { flex: 1; min-width: 0; display: flex; overflow: hidden; white-space: nowrap; }
.dir { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; direction: rtl; text-align: left; color: var(--text-4); }
.nombre { flex: none; max-width: 100%; overflow: hidden; text-overflow: ellipsis; }
.n { flex: none; font-size: var(--t-sm); }
.n.add { color: var(--st-done); }
.n.del { color: var(--danger); }
.n.sub { color: var(--text-4); }
.kind { flex: none; width: 18px; font-style: normal; font-size: var(--t-xs); font-weight: 700; text-align: center; color: var(--text-4); }
.kind.A { color: var(--st-done); }
.kind.D { color: var(--danger); }
.gen { width: 100%; display: flex; align-items: center; gap: 6px; min-height: 44px; padding: 0 var(--gutter); font-size: var(--t-md); font-weight: 600; color: var(--text-3, var(--text-2)); touch-action: manipulation; }
.chev { transition: rotate 0.2s; }
.chev.rot { rotate: 90deg; }
.mas { padding: 10px var(--gutter); font-size: var(--t-sm); color: var(--text-4); }
@media (hover: hover) and (pointer: fine) {
  .arch:hover { background: var(--surface-2); }
  .arch.on:hover { background: var(--accent-soft); }
}
</style>
