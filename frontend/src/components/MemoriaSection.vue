<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ApiError, type MemoriaEstado } from '../api/types'
import { borrarMemoria, getMemoriaEstado, reindexarMemoria } from '../state/app'
import { resumenIndice } from '../lib/fuentes'
import { ago, useNow } from '../lib/time'
import { gsap, haptic, isSoft, useGsap } from '../motion'
import { t } from '../i18n'
import Icon from './Icon.vue'
import ConfirmSheet from './ConfirmSheet.vue'
import OrdenarMemorias from './OrdenarMemorias.vue'
import { registrarUso } from '../state/usoRegistro'

const now = useNow()
const estado = ref<MemoriaEstado | null>(null)
const error = ref(false)
const aviso = ref<string | null>(null)
const ocupado = ref<'reindexar' | 'borrar' | null>(null)
const preguntando = ref(false)

const resumen = computed(() => (estado.value ? resumenIndice(estado.value, ago(estado.value.ultima_actualizacion, now.value)) : ''))
const engram = computed(() => {
  const e = estado.value?.engram
  if (e === 'ok') return { clase: 'ok', texto: t('secciones.memoria.engramOk'), detalle: t('secciones.memoria.engramOkDetalle') }
  if (e === 'deshabilitado') return { clase: 'off', texto: t('secciones.memoria.engramOff'), detalle: t('secciones.memoria.engramOffDetalle') }
  return { clase: 'off', texto: t('secciones.memoria.engramNo'), detalle: t('secciones.memoria.engramNoDetalle') }
})

let refresco: ReturnType<typeof setTimeout> | undefined
async function cargar() {
  try {
    estado.value = await getMemoriaEstado()
    error.value = false
  } catch {
    error.value = true
  }
  clearTimeout(refresco)
  // Un solo vistazo extra mientras se arma el índice, sin quedarse consultando.
  if (estado.value?.actualizando) refresco = setTimeout(cargar, 6000)
}

async function reindexar() {
  if (ocupado.value) return
  ocupado.value = 'reindexar'
  aviso.value = null
  haptic(10)
  try {
    await reindexarMemoria()
    aviso.value = t('secciones.memoria.rearmando')
    await cargar()
  } catch (e) {
    aviso.value = e instanceof ApiError && e.status === 429 ? t('secciones.memoria.rearmoPoco') : e instanceof ApiError && e.status === 409 ? t('secciones.memoria.apagada') : t('secciones.memoria.noRearme')
  } finally {
    ocupado.value = null
  }
}

async function borrar() {
  ocupado.value = 'borrar'
  try {
    await borrarMemoria()
    preguntando.value = false
    aviso.value = t('secciones.memoria.borrado')
    await cargar()
  } catch {
    aviso.value = t('secciones.memoria.noBorre')
    preguntando.value = false
  } finally {
    ocupado.value = null
  }
}

const { run } = useGsap()
const statusEl = ref<HTMLElement | null>(null)
watch(resumen, async (a, b) => {
  if (!b || a === b || isSoft()) return
  await nextTick()
  if (statusEl.value) run(() => gsap.from(statusEl.value, { opacity: 0, y: 4, duration: 0.35, ease: 'power3.out' }))
})

onMounted(() => {
  registrarUso('memoria')
  void cargar()
})
onBeforeUnmount(() => clearTimeout(refresco))
</script>

<template>
  <div class="card rows mem">
    <div class="row inline">
      <span class="r-txt">{{ t('secciones.memoria.titulo') }}<small>{{ t('secciones.memoria.desc') }}</small></span>
      <span class="switch" role="switch" :aria-checked="!!estado?.habilitada" aria-readonly="true" :aria-label="t('secciones.memoria.titulo')" :class="{ on: estado?.habilitada }"><i /></span>
    </div>

    <div class="row">
      <span class="r-txt">
        {{ t('secciones.memoria.indice') }}
        <small ref="statusEl" class="estado" aria-live="polite">
          <span v-if="estado?.actualizando" class="spin" aria-hidden="true" />
          <template v-if="error">{{ t('secciones.memoria.errorEstado') }}</template>
          <template v-else-if="!estado">{{ t('secciones.memoria.cargando') }}</template>
          <template v-else>{{ resumen }}</template>
        </small>
      </span>
      <div class="acciones">
        <button class="btn" :disabled="!!ocupado || !estado?.habilitada" @click="reindexar">
          <Icon name="refresh" :size="14" :class="{ girando: ocupado === 'reindexar' }" />
          {{ ocupado === 'reindexar' ? t('secciones.memoria.rearmandoBtn') : t('secciones.memoria.reindexar') }}
        </button>
        <button class="btn danger" :disabled="!!ocupado || !estado?.indexados" @click="preguntando = true">
          <Icon name="trash" :size="14" /> {{ t('secciones.memoria.borrarIndice') }}
        </button>
      </div>
    </div>

    <div class="row inline">
      <span class="r-txt">{{ t('secciones.memoria.engram') }}<small>{{ estado ? engram.detalle : t('secciones.memoria.cargando') }}</small></span>
      <span v-if="estado" class="engram" :class="engram.clase"><i aria-hidden="true" />{{ engram.texto }}</span>
    </div>

    <Transition name="aviso">
      <p v-if="aviso" class="aviso" role="status">{{ aviso }}</p>
    </Transition>
    <p class="nota"><Icon name="lock" :size="13" /> {{ t('secciones.memoria.nota') }}</p>
  </div>

  <OrdenarMemorias v-if="estado?.engram === 'ok'" />

  <ConfirmSheet
    :open="preguntando"
    :busy="ocupado === 'borrar'"
    :title="t('secciones.memoria.borrarTitulo')"
    :confirm-label="t('secciones.memoria.borrarIndice')"
    :busy-label="t('secciones.memoria.borrando')"
    @confirm="borrar"
    @cancel="preguntando = false"
  >
    {{ t('secciones.memoria.borrarCuerpo') }}
  </ConfirmSheet>
</template>

<style scoped>
.card { min-width: 0; border-radius: var(--r-card); background: var(--surface); box-shadow: var(--sombra-aro); }
.rows { padding: 4px 18px 14px; }
.row { display: flex; flex-direction: column; align-items: stretch; gap: 12px; width: 100%; padding: 16px 0; }
.row + .row { border-top: 1px solid var(--line); }
.row.inline { flex-direction: row; align-items: center; justify-content: space-between; gap: 16px; }
.r-txt { display: grid; gap: 3px; font-size: var(--t-lg); font-weight: 540; color: var(--text); min-width: 0; }
.r-txt small { font-size: var(--t-sm); font-weight: 400; line-height: 1.4; color: var(--text-4); }
.estado { display: flex; align-items: center; gap: 7px; color: var(--text-3) !important; }
.spin {
  flex: none;
  width: 10px;
  height: 10px;
  border-radius: var(--r-circulo);
  border: 1.5px solid var(--accent);
  border-right-color: transparent;
  animation: giro 0.8s linear infinite;
}
.girando { animation: giro 0.9s linear infinite; }
@keyframes giro { to { transform: rotate(360deg); } }
.acciones { display: flex; flex-wrap: wrap; gap: 8px; }
.btn {
  height: 38px;
  border-radius: var(--r-md);
  font-size: var(--t-md);
  font-weight: 580;
  color: var(--text-2);
  background: var(--bg-2);
  box-shadow: var(--sombra-aro-2);
  transition: background 0.2s, scale 0.3s var(--spring), opacity 0.2s;
}
.btn:hover { background: var(--surface-hover); }
.btn:active { scale: var(--press-scale); }
.btn:disabled { opacity: 0.5; pointer-events: none; }
.btn.danger { color: var(--danger); background: color-mix(in srgb, var(--danger) 12%, transparent); box-shadow: none; }
.engram { flex: none; display: inline-flex; align-items: center; gap: 8px; font-size: var(--t-md); font-weight: 560; color: var(--text-3); }
.engram i { width: 8px; height: 8px; border-radius: var(--r-circulo); background: var(--text-4); }
.engram.ok { color: var(--text); }
.engram.ok i { background: var(--st-done); box-shadow: 0 0 0 3px color-mix(in srgb, var(--st-done) 22%, transparent); }
.aviso { margin: 2px 0 10px; padding: 9px 12px; border-radius: var(--r-md); font-size: var(--t-md); color: var(--text-2); background: var(--accent-soft); box-shadow: var(--sombra-aro-accent); }
.nota { display: flex; align-items: flex-start; gap: 8px; margin: 2px 0 0; padding-top: 12px; border-top: 1px solid var(--line); font-size: var(--t-sm); line-height: 1.45; color: var(--text-4); }
.nota :deep(svg) { flex: none; margin-top: 1px; }
.aviso-enter-active { transition: opacity 0.25s, transform 0.4s var(--spring); }
.aviso-leave-active { transition: opacity 0.15s; }
.aviso-enter-from { opacity: 0; transform: translateY(-4px); }
.aviso-leave-to { opacity: 0; }
:root[data-motion='soft'] .aviso-enter-from { transform: none; }
:root[data-motion='soft'] .spin,
:root[data-motion='soft'] .girando { animation-duration: 2.4s; }
@media (min-width: 1024px) {
  .row { flex-direction: row; align-items: center; justify-content: space-between; gap: 24px; }
  .acciones { flex: none; }
}
</style>
