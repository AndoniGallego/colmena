<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import type { Mr } from '../api/mrsApi'
import { t } from '../i18n'
import { haptic } from '../motion'
import { abrirSesion, aprobar, descartar, marcarDraft, mrs, pausar, pedirActualizacion, pedirPin, reintentar } from '../state/mrs'
import type { Accion } from '../state/mrs'
import { openSessionChat } from '../state/session'
import Icon from './Icon.vue'

type IconName = InstanceType<typeof Icon>['$props']['name']
interface Boton {
  id: string
  label: string
  icon: IconName
  /** Qué valor de mrs.busy muestra el spinner en este botón. */
  busy?: Accion
  tono?: 'prim' | 'merge' | 'danger'
  /** Solo ícono: el texto va en aria-label y title. */
  solo?: boolean
  run: () => void
}

const props = defineProps<{ m: Mr; sesion: { id: string; nombre: string } | null }>()
const emit = defineEmits<{ reviewers: [] }>()

const ocupada = computed(() => !!mrs.busy && mrs.busyRef === props.m.ref)
const copiado = ref(false)
let tCopia: ReturnType<typeof setTimeout> | undefined
onBeforeUnmount(() => clearTimeout(tCopia))

const mergeable = computed(() => {
  const m = props.m
  return !m.conflictos && !m.draft && m.puede_mergear && m.aprobaciones.faltan === 0
})

/** Lo que se hace con el MR, a la vista: primero lo que resuelve, después lo de rutina. */
const principales = computed<Boton[]>(() => {
  const m = props.m
  const o: Boton[] = []
  if (m.pausado) o.push({ id: 'reanudar', label: t('cambios.mrs.acc.sacarPausa'), icon: 'play', busy: 'pausa', tono: 'prim', run: () => void pausar(m.ref, false) })
  else if (props.sesion) {
    const id = props.sesion.id
    o.push({ id: 'ver', label: t('cambios.mrs.acc.verSesion'), icon: 'terminal', tono: 'prim', run: () => openSessionChat(id) })
  } else if (m.rol === 'autor') o.push({ id: 'sesion', label: t('cambios.mrs.acc.abrirSesion'), icon: 'terminal', busy: 'sesion', tono: 'prim', run: () => void abrirSesion(m.ref) })
  if (mergeable.value) o.push({ id: 'mergear', label: t('cambios.mrs.mergear'), icon: 'merge', tono: 'merge', run: () => pedirPin('mergear', m.ref) })
  const primera = m.necesita[0]
  if (primera) o.push({ id: 'visto', label: t('cambios.mrs.acc.yaLoVi'), icon: 'check', run: () => void descartar(m.ref, primera.clave) })
  if (m.aprobaciones.yo) o.push({ id: 'desaprobar', label: t('cambios.mrs.acc.quitarAprobacion'), icon: 'minus', busy: 'desaprobar', run: () => void aprobar(m.ref, false) })
  else if (m.aprobaciones.puedo) o.push({ id: 'aprobar', label: t('cambios.mrs.acc.aprobar'), icon: 'check', busy: 'aprobar', run: () => void aprobar(m.ref, true) })
  if (m.pipeline.id && (m.pipeline.estado === 'fallo' || m.pipeline.estado === 'cancelado')) {
    const pid = m.pipeline.id
    o.push({ id: 'reintentar', label: t('cambios.mrs.reintentar'), icon: 'refresh', busy: 'reintentar', run: () => void reintentar(m.ref, pid) })
  }
  return o
})

const secundarias = computed<Boton[]>(() => {
  const m = props.m
  const o: Boton[] = []
  if (props.sesion) o.push({ id: 'pedir', label: t('cambios.mrs.acc.pedir'), icon: 'chat', busy: 'pedir', solo: true, run: () => void pedirActualizacion(m.ref) })
  if (m.rol === 'autor') {
    o.push(m.draft
      ? { id: 'listo', label: t('cambios.mrs.acc.quitarDraft'), icon: 'pen', busy: 'listo', solo: true, run: () => void marcarDraft(m.ref, false) }
      : { id: 'draft', label: t('cambios.mrs.acc.marcarDraft'), icon: 'pen', busy: 'draft', solo: true, run: () => void marcarDraft(m.ref, true) })
    o.push({ id: 'reviewers', label: t('cambios.mrs.acc.reviewers'), icon: 'users', solo: true, run: () => emit('reviewers') })
  }
  if (!m.pausado) o.push({ id: 'pausar', label: t('cambios.mrs.acc.pausar'), icon: 'pause', busy: 'pausa', solo: true, run: () => void pausar(m.ref, true) })
  o.push({ id: 'copiar', label: copiado.value ? t('cambios.mrs.acc.linkCopiado') : t('cambios.mrs.acc.copiarLink'), icon: copiado.value ? 'check' : 'link', solo: true, run: () => void copiar() })
  if (m.rol === 'autor') o.push({ id: 'cerrar', label: t('cambios.mrs.acc.cerrarSinMergear'), icon: 'close', tono: 'danger', solo: true, run: () => pedirPin('cerrar', m.ref) })
  return o
})

async function copiar() {
  try {
    await navigator.clipboard.writeText(props.m.url)
  } catch {
    return
  }
  copiado.value = true
  clearTimeout(tCopia)
  tCopia = setTimeout(() => (copiado.value = false), 1400)
}

const girando = (b: Boton) => ocupada.value && !!b.busy && mrs.busy === b.busy
const apagado = (b: Boton) => b.id !== 'copiar' && b.id !== 'ver' && (ocupada.value || (!!mrs.busy && !!b.busy))

function tocar(b: Boton) {
  if (apagado(b)) return
  haptic(5)
  b.run()
}
</script>

<template>
  <div class="acciones" :class="{ urge: m.necesita.length > 0 && !m.pausado }" role="group" :aria-label="t('cambios.mrs.acc.accionesDe', { iid: m.iid })">
    <div class="prin">
      <button
        v-for="b in principales"
        :key="b.id"
        type="button"
        class="btn btn-sm ac hit"
        :class="[b.tono, { girando: girando(b) }]"
        :data-accion="b.id"
        :disabled="apagado(b)"
        @click="tocar(b)"
      >
        <span v-if="girando(b)" class="spin" aria-hidden="true" />
        <Icon v-else :name="b.icon" :size="13" />
        {{ b.label }}
      </button>
    </div>
    <div class="sec">
      <button
        v-for="b in secundarias"
        :key="b.id"
        type="button"
        class="btn btn-ghost btn-icon btn-sm ic hit"
        :class="[b.tono, { girando: girando(b), hecho: b.id === 'copiar' && copiado }]"
        :data-accion="b.id"
        :aria-label="b.label"
        :title="b.label"
        :disabled="apagado(b)"
        @click="tocar(b)"
      >
        <span v-if="girando(b)" class="spin" aria-hidden="true" />
        <Transition name="icon-swap" mode="out-in" v-else>
          <Icon :key="b.icon" :name="b.icon" :size="15" />
        </Transition>
      </button>
      <a class="btn btn-ghost btn-icon btn-sm ic hit" :href="m.url" target="_blank" rel="noopener noreferrer" :aria-label="t('cambios.mrs.acc.abrirGitlabDe', { iid: m.iid })" :title="t('cambios.mrs.acc.abrirGitlab')">
        <Icon name="external" :size="15" />
      </a>
    </div>
  </div>
</template>

<style scoped>
.acciones { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
.prin { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
.sec { display: flex; align-items: center; gap: 2px; flex: none; }

.ac {
  gap: 6px;
  color: var(--text-2);
  background: var(--surface-2);
  box-shadow: var(--sombra-aro);
  transition: background-color 0.15s var(--ease-out), color 0.15s var(--ease-out), scale 0.15s var(--ease-out);
}
.ac :deep(svg) { flex: none; color: var(--text-3); transition: color 0.15s var(--ease-out); }
.ac:active:not(:disabled) { scale: 0.96; }
.ac.prim { color: var(--text); }
.ac.prim :deep(svg) { color: var(--text-2); }
.ac.merge { color: var(--accent-fill-ink); background: var(--accent-fill); box-shadow: var(--sombra-aro-fill); }
.ac.merge :deep(svg) { color: inherit; }
.urge .ac.prim { color: var(--accent); background: var(--accent-soft); box-shadow: none; }
.urge .ac.prim :deep(svg) { color: inherit; }
@media (hover: hover) and (pointer: fine) {
  .ac:hover:not(:disabled) { color: var(--text); background: var(--surface-hover); }
  .ac:hover:not(:disabled) :deep(svg) { color: var(--text-2); }
  .ac.merge:hover:not(:disabled) { color: var(--accent-fill-ink); background: var(--accent-fill); filter: brightness(1.06); }
  .ic.danger:hover:not(:disabled) { color: var(--danger); background: var(--danger-soft); }
}
.ac:disabled, .ic:disabled { opacity: 0.45; cursor: default; }
.ac.girando, .ic.girando { opacity: 1; }
.spin { width: 11px; height: 11px; }

.ic { color: var(--text-3); background: transparent; box-shadow: none; transition: color 0.15s var(--ease-out), background-color 0.15s var(--ease-out), scale 0.15s var(--ease-out); }
.ic:active:not(:disabled) { scale: 0.96; }
.ic.hecho { color: var(--st-done); }

/* Celu: una sola tira que se desliza de costado, con el borde derecho desvanecido para que se note que sigue. */
@media (max-width: 639px) {
  .acciones {
    justify-content: flex-start;
    gap: 6px;
    margin-inline-end: -12px;
    padding-inline-end: 24px;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
    touch-action: pan-x pan-y;
    -webkit-mask-image: linear-gradient(90deg, #000 calc(100% - 28px), transparent);
    mask-image: linear-gradient(90deg, #000 calc(100% - 28px), transparent);
  }
  .acciones::-webkit-scrollbar { display: none; }
  .prin { flex: none; flex-wrap: nowrap; }
  .ac { flex: none; }
  .sec { gap: 4px; }
}
@media (pointer: coarse) {
  .ac { min-height: 36px; }
  .ic { min-width: 40px; min-height: 40px; }
}
:root[data-motion='soft'] .ac:active, :root[data-motion='soft'] .ic:active { scale: none; }
</style>
