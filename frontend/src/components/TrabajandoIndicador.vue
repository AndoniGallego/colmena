<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { t } from '../i18n'
import { herramientaEnCurso, inicioDelTurno, relojTrabajo, trabajoTerminado } from '../lib/trabajando'
import type { IndexedItem } from '../lib/transcript'

const props = withDefaults(
  defineProps<{
    working: boolean
    items: IndexedItem[]
    sessionId: string | null
    turnoTs?: string
    enviadoTs?: string
    cargado?: boolean
    estado?: string
    /** Cuándo se aprobó o contestó desde esta pantalla (ms): la espera a Ando no cuenta. */
    retomadoMs?: number | null
  }>(),
  { cargado: true, retomadoMs: null },
)

const ahora = ref(Date.now())
/** Si el hilo no trae el mensaje de Ando, cuenta desde que se vio trabajar. */
const visto = ref<number | null>(null)
const fin = ref<number | null>(null)
let tic: ReturnType<typeof setInterval> | undefined

/** Se la vio frenada por un permiso y retomar: el reloj arranca ahí, aunque la aprobación haya llegado de otro lado. */
const retomadoAca = ref<number | null>(null)
let esperaba = false
const retomado = computed(() => Math.max(retomadoAca.value ?? 0, props.retomadoMs ?? 0) || null)
const inicio = computed(() => inicioDelTurno(props.items, props.turnoTs, props.enviadoTs, retomado.value) ?? visto.value)
/** Lo que trabajó en este turno antes de frenar por el permiso; suma solo si el reloj cuenta desde que retomó. */
const previo = ref(0)
const trabajado = (hasta: number) => (inicio.value === null ? 0 : hasta - inicio.value + (inicio.value === retomado.value ? previo.value : 0))
/** Sin el chat cargado el inicio del turno puede ser el de uno viejo: mejor sin reloj que uno que miente. */
const reloj = computed(() => (inicio.value === null || props.cargado === false ? '' : relojTrabajo(trabajado(ahora.value))))
const herramienta = computed(() => herramientaEnCurso(props.items))
const etiqueta = computed(() => (props.working ? t('chat.trabajando') : fin.value !== null ? trabajoTerminado(fin.value) : ''))

function parar() {
  clearInterval(tic)
  tic = undefined
}

function arrancar() {
  ahora.value = Date.now()
  if (tic) return
  // Con la pestaña oculta no se pinta nada: el reloj se pone al día al volver.
  tic = setInterval(() => {
    if (typeof document === 'undefined' || !document.hidden) ahora.value = Date.now()
  }, 1000)
}

// Antes que el de `working`: si los dos cambian juntos, ya se sabe que venía de esperar.
watch(
  () => props.estado,
  (e) => {
    if (e === 'blocked') esperaba = true
  },
  { immediate: true },
)

watch(
  () => props.working,
  (on, antes) => {
    if (on) {
      if (esperaba && antes === false) retomadoAca.value = Date.now()
      esperaba = false
      fin.value = null
      visto.value ??= Date.now()
      arrancar()
      return
    }
    parar()
    // Frenado esperando una respuesta o un permiso: el turno no terminó; la espera no cuenta como trabajo.
    if (antes && inicio.value !== null && props.estado === 'blocked') previo.value = trabajado(Date.now())
    else {
      if (antes && inicio.value !== null) fin.value = trabajado(Date.now())
      previo.value = 0
    }
    visto.value = null
  },
  { immediate: true },
)

watch(
  () => props.sessionId,
  () => {
    retomadoAca.value = null
    previo.value = 0
    esperaba = props.estado === 'blocked'
    fin.value = null
    visto.value = props.working ? Date.now() : null
  },
)

onBeforeUnmount(parar)
</script>

<template>
  <Transition name="work">
    <p v-if="working || fin !== null" class="working mono" :class="{ fin: !working }">
      <span class="sr-only" role="status">{{ working ? t('chat.trabajando') : t('chat.turno.termino') }}</span>
      <span v-if="working" class="bars" aria-hidden="true"><i /><i /><i /></span>
      <span class="w-lbl" aria-hidden="true">
        <Transition name="lbl" mode="out-in">
          <span :key="etiqueta" class="w-word" :class="{ respira: working }">{{ etiqueta }}</span>
        </Transition>
      </span>
      <span v-if="working && herramienta" class="w-tool" aria-hidden="true">
        <Transition name="lbl" mode="out-in">
          <span :key="herramienta" class="w-tool-txt" :title="herramienta">{{ herramienta }}</span>
        </Transition>
      </span>
      <span v-if="working && reloj" class="w-time num" aria-hidden="true">{{ reloj }}</span>
    </p>
  </Transition>
</template>

<style scoped>
.working {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  margin: 10px 0 0 26px;
  font-size: var(--t-sm);
  letter-spacing: 0.04em;
  color: var(--accent);
}
.working.fin {
  color: var(--text-4);
}
.w-lbl,
.w-tool {
  display: inline-grid;
  min-width: 0;
  overflow: hidden;
}
.w-lbl {
  flex: none;
}
.w-tool {
  flex: 0 1 auto;
  color: var(--text-3);
}
.w-tool::before,
.w-time::before {
  content: '·';
  margin-right: 9px;
  color: var(--text-4);
}
.w-tool {
  grid-template-columns: auto minmax(0, 1fr);
}
.w-tool-txt {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  letter-spacing: 0;
}
.w-time {
  flex: none;
  color: var(--text-3);
  font-variant-numeric: tabular-nums;
  letter-spacing: 0;
}
/* La palabra respira (solo opacidad): sin recuadro detrás, que en el celu se veía cuadrado. */
.w-word.respira {
  animation: respira 2.6s var(--ease-in-out) infinite;
}
@keyframes respira {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.55; }
}
.bars {
  display: inline-flex;
  flex: none;
  align-items: flex-end;
  gap: 2px;
  height: 12px;
}
.bars i {
  width: 3px;
  height: 100%;
  border-radius: 1px;
  background: currentColor;
  transform-origin: bottom;
  animation: bar 1.1s var(--ease-in-out) infinite;
}
.bars i:nth-child(2) { animation-delay: 0.15s; }
.bars i:nth-child(3) { animation-delay: 0.3s; }
@keyframes bar {
  0%, 100% { transform: scaleY(0.3); }
  50% { transform: scaleY(1); }
}
:root[data-hidden] .bars i { animation-play-state: paused; }
:root[data-motion='soft'] .bars i { animation: none; }
:root[data-hidden] .w-word.respira { animation-play-state: paused; }
:root[data-motion='soft'] .w-word.respira { animation: none; }
@media (prefers-reduced-motion: reduce) {
  .bars i,
  .w-word.respira { animation: none; }
}
/* La etiqueta se reemplaza subiendo, como en StatusPill; en modo suave solo se funde. */
.lbl-enter-active { transition: transform 0.35s var(--ease-out), opacity 0.25s; }
.lbl-leave-active { transition: transform 0.18s ease-in, opacity 0.15s; }
.lbl-enter-from { transform: translateY(8px); opacity: 0; }
.lbl-leave-to { transform: translateY(-8px); opacity: 0; }
:root[data-motion='soft'] .lbl-enter-from,
:root[data-motion='soft'] .lbl-leave-to { transform: none; }
.work-enter-active { transition: opacity 0.3s, transform 0.5s var(--spring); }
.work-leave-active { transition: opacity 0.15s; }
.work-enter-from { opacity: 0; transform: translateY(6px); }
.work-leave-to { opacity: 0; }
:root[data-motion='soft'] .work-enter-from { transform: none; }
</style>
