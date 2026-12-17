<script setup lang="ts">
import { computed } from 'vue'
import type { Mr } from '../api/mrsApi'
import { t } from '../i18n'
import { ago, fechaLarga } from '../lib/time'
import { mrs } from '../state/mrs'
import Icon from './Icon.vue'
import MrAcciones from './MrAcciones.vue'

const props = defineProps<{ m: Mr; now: number; sesion?: { id: string; nombre: string } | null; resaltado: boolean }>()
defineEmits<{ reviewers: [ref: string] }>()

const necesita = computed(() => props.m.necesita.length > 0)
const ocupada = computed(() => !!mrs.busy && mrs.busyRef === props.m.ref)

/** Qué le pasa al MR, en una línea: lo que pide o, si no pide nada, en qué anda. */
const motivo = computed(() => {
  const n = props.m.necesita
  if (n.length) return n[0].texto
  const m = props.m
  const a = m.aprobaciones
  const listo = !m.draft && !m.conflictos && m.puede_mergear && a.faltan === 0 && (m.pipeline.estado === 'ok' || m.pipeline.estado === 'sin')
  if (listo) return t('cambios.mrs.fila.listo')
  const partes: string[] = []
  if (m.draft) partes.push(t('cambios.mrs.fila.draft'))
  if (m.pipeline.estado === 'corriendo') partes.push(t('cambios.mrs.fila.pipeCorriendo'))
  else if (m.pipeline.estado === 'manual') partes.push(t('cambios.mrs.fila.pipeManual'))
  if (a.requeridas) partes.push(t('cambios.mrs.fila.aprobaciones', { dadas: a.dadas, requeridas: a.requeridas }))
  else if (a.dadas) partes.push(t('cambios.mrs.fila.aprobadas', a.dadas))
  return partes.join(' · ') || t('cambios.mrs.fila.esperando')
})
const extra = computed(() => Math.max(0, props.m.necesita.length - 1))
const sufijo = computed(() => {
  if (props.m.rol === 'revisor') return t('cambios.mrs.fila.de', { quien: props.m.autor.nombre.split(' ')[0] || props.m.autor.username })
  return props.sesion ? t('cambios.mrs.fila.en', { sesion: props.sesion.nombre }) : t('cambios.mrs.fila.sinSesion')
})
const punto = computed(() => (necesita.value ? 'necesita' : props.m.pipeline.estado === 'corriendo' ? 'corriendo' : 'quieto'))
const edad = computed(() => (props.m.actualizado ? ago(props.m.actualizado, props.now) : ''))
const err = computed(() => mrs.errFila[props.m.ref] ?? '')
const ok = computed(() => mrs.okFila[props.m.ref] ?? '')

</script>

<template>
  <article class="fila" :class="{ necesita, resaltado, pausado: m.pausado, ocupada }" :aria-busy="ocupada">
    <i class="punto" :class="punto" aria-hidden="true" />
    <div class="cuerpo">
      <p class="l1">
        <span class="id mono">{{ m.repo_corto }} <b>!{{ m.iid }}</b></span>
        <span class="razon">
          <span class="motivo" :class="{ fuerte: necesita }">{{ motivo }}</span>
          <b v-if="extra" class="mas-n mono">+{{ extra }}</b>
          <span class="suf" :class="{ sin: !sesion && m.rol === 'autor' }">· {{ sufijo }}</span>
        </span>
        <time v-if="edad" class="edad" :datetime="m.actualizado" :title="fechaLarga(m.actualizado)">{{ edad }}</time>
      </p>
      <p class="tit" :title="m.titulo">{{ m.titulo }}</p>
      <Transition name="msg">
        <p v-if="err" :key="'e' + err" class="msg err" role="alert"><Icon name="warn" :size="12" /> {{ err }}</p>
        <p v-else-if="ok" :key="'o' + ok" class="msg ok" role="status"><Icon name="check" :size="12" /> {{ ok }}</p>
      </Transition>
      <MrAcciones class="acts" :m="m" :sesion="sesion ?? null" @reviewers="$emit('reviewers', m.ref)" />
    </div>
  </article>
</template>

<style scoped>
.fila {
  position: relative;
  isolation: isolate;
  display: grid;
  grid-template-columns: 10px minmax(0, 1fr);
  align-items: start;
  column-gap: 12px;
  padding: 12px 12px 10px 14px;
  border-radius: var(--r-lg);
  background: var(--surface);
  box-shadow: var(--sombra-aro);
  transition: background-color 0.2s var(--ease-out), opacity 0.25s var(--ease-out);
}
.fila:hover { background: var(--surface-hover); }
/* Pulso de llegada (aviso o link): una sola vez, sobre una capa aparte para animar solo opacidad. */
.fila::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  background: var(--accent-soft);
  box-shadow: var(--sombra-aro-accent);
  opacity: 0;
  pointer-events: none;
}
.fila.resaltado::before { animation: fila-pulso 0.9s var(--ease-out) 1 both; }
@keyframes fila-pulso {
  0% { opacity: 0; }
  25% { opacity: 1; }
  100% { opacity: 0.35; }
}
.fila.pausado { opacity: 0.72; }
.fila.pausado:hover { opacity: 1; }

.punto { align-self: start; position: relative; width: 8px; height: 9px; margin-top: 6px; clip-path: polygon(50% 0%, 100% 25%, 100% 75%, 50% 100%, 0% 75%, 0% 25%); background: var(--text-4); }
.punto.necesita { background: var(--danger); }
.punto.corriendo { background: var(--st-working); }
.punto.corriendo::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: var(--st-working);
  animation: punto-onda 1.8s var(--ease-out) infinite;
}
@keyframes punto-onda {
  0% { transform: scale(1); opacity: 0.6; }
  80%, 100% { transform: scale(2.6); opacity: 0; }
}

.cuerpo { min-width: 0; display: grid; gap: 3px; }
.l1 { margin: 0; display: flex; align-items: baseline; gap: 6px; min-width: 0; font-size: var(--t-md); line-height: 1.4; white-space: nowrap; }
.id { flex: none; font-size: var(--t-sm); color: var(--text-3); }
.id b { font-weight: 600; color: var(--text-2); }
.motivo { min-width: 0; overflow: hidden; text-overflow: ellipsis; font-weight: 560; color: var(--text-2); }
.motivo.fuerte { font-weight: 620; color: var(--text); }
.razon { min-width: 0; display: flex; align-items: baseline; gap: 6px; }
.mas-n { flex: none; padding: 0 6px; border-radius: var(--r-pill); font-size: var(--t-xs); font-weight: 600; color: var(--danger); background: var(--danger-soft); }
.suf { flex: none; max-width: 40%; overflow: hidden; text-overflow: ellipsis; color: var(--text-3); }
.suf.sin { color: var(--text-4); }
.edad { flex: none; margin-left: auto; padding-left: 8px; font-size: var(--t-xs); font-weight: 560; color: var(--text-4); font-variant-numeric: tabular-nums; }
.tit { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: var(--t-md); color: var(--text-3); }

.msg { margin: 3px 0 0; display: flex; align-items: center; gap: 5px; font-size: var(--t-sm); font-weight: 560; overflow-wrap: anywhere; }
.msg :deep(svg) { flex: none; }
.msg.err { color: var(--danger); }
.msg.ok { color: var(--st-done); }
.msg-enter-active { transition: opacity 0.2s var(--ease-out), transform 0.25s var(--ease-out); }
.msg-leave-active { transition: opacity 0.12s var(--ease-out); }
.msg-enter-from { opacity: 0; transform: translateY(-3px); }
.msg-leave-to { opacity: 0; }

.acts { margin-top: 7px; }

@media (max-width: 639px) {
  .l1 { display: grid; grid-template-columns: minmax(0, 1fr) auto; row-gap: 2px; }
  .razon { grid-column: 1 / -1; grid-row: 2; }
  .edad { grid-column: 2; grid-row: 1; }
  .suf { max-width: 45%; }
}

:root[data-motion='soft'] .fila.resaltado::before { animation-duration: 0.12s; }
:root[data-motion='soft'] .punto.corriendo::after { animation: none; }
:root[data-motion='soft'] .msg-enter-active { transition: opacity 0.12s; }
:root[data-motion='soft'] .msg-enter-from { transform: none; }
@media (prefers-reduced-motion: reduce) {
  .fila.resaltado::before { animation-duration: 0.12s; }
  .punto.corriendo::after { animation: none; }
  .msg-enter-from { transform: none; }
}
</style>
