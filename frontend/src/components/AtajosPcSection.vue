<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { armarAtajoElegido, armarAtajoWindows, TECLAS_ELEGIBLES, type AccionPc } from '../lib/atajosWindows'
import { desktop } from '../lib/viewport'
import { capturandoAtajo, soltarCaptura, tomarCaptura } from '../state/atajosEstado'
import { atajosPc, cambiarAtajoPc, cargarAtajosPc, partesAtajoPc } from '../state/atajosPc'
import { t } from '../i18n'

const partes = (atajo: string) =>
  partesAtajoPc(atajo).flatMap((txt, i) => (i ? [{ txt: '+', tecla: false }, { txt, tecla: true }] : [{ txt, tecla: true }]))

const MODIFICADORES = [
  { id: 'ctrl', txt: 'Ctrl' },
  { id: 'alt', txt: 'Alt' },
  { id: 'shift', txt: 'Shift' },
] as const
const raiz = ref<HTMLElement | null>(null)
const pendiente = ref<AccionPc | null>(null)
const capturando = ref<AccionPc | null>(null)
const errorAt = ref<{ accion: AccionPc; texto: string } | null>(null)
const armando = ref(false)
const mods = ref({ ctrl: false, alt: false, shift: false })
const teclaElegida = ref('')

const sinTecladoFisico = () => {
  try {
    return window.matchMedia('(hover: none) and (pointer: coarse)').matches
  } catch {
    return false
  }
}
const nombreCodigo = (code: string) => partesAtajoPc(code.replace(/^(Key|Digit)/, ''))[0]

function soltar() {
  window.removeEventListener('keydown', onCaptura, true)
  soltarCaptura(cancelarCaptura)
  armando.value = false
  if (!capturando.value) return
  capturando.value = null
  capturandoAtajo.value = false
}

function empezarCaptura(accion: AccionPc) {
  errorAt.value = null
  tomarCaptura(cancelarCaptura)
  window.removeEventListener('keydown', onCaptura, true)
  capturando.value = accion
  capturandoAtajo.value = true
  mods.value = { ctrl: false, alt: false, shift: false }
  teclaElegida.value = ''
  armando.value = false
  if (sinTecladoFisico()) abrirPanel()
  else window.addEventListener('keydown', onCaptura, true)
}

function abrirPanel() {
  window.removeEventListener('keydown', onCaptura, true)
  armando.value = true
  void nextTick(() => raiz.value?.querySelector<HTMLElement>('.at-armar button[aria-pressed]')?.focus())
}

function enfocar(accion: AccionPc) {
  void nextTick(() => raiz.value?.querySelector<HTMLElement>(`button[data-atajo="${accion}"]`)?.focus())
}

function cancelarCaptura() {
  const accion = capturando.value
  errorAt.value = null
  soltar()
  if (accion) enfocar(accion)
}

async function pedir(accion: AccionPc, atajo: string) {
  pendiente.value = accion
  try {
    const texto = await cambiarAtajoPc(accion, atajo)
    errorAt.value = texto ? { accion, texto } : null
  } finally {
    pendiente.value = null
  }
  enfocar(accion)
}

/** Lo que dice la fila de un atajo armado (capturado o elegido): 'enviar', 'igual' o el texto del error. */
function revisar(accion: AccionPc, atajo: string): { error: string } | 'igual' | 'enviar' {
  if (atajo === 'invalido') return { error: t('ajustes.atajosPc.error.invalido') }
  const filas = atajosPc.value.atajos ?? []
  if (filas.find((f) => f.accion === accion)?.atajo === atajo) return 'igual'
  const otra = filas.find((f) => f.accion !== accion && f.atajo === atajo)
  if (otra) return { error: t('ajustes.atajosPc.error.duplicado', { otra: t(`ajustes.atajosPc.accion.${otra.accion}`) }) }
  return 'enviar'
}

function onCaptura(e: KeyboardEvent) {
  const accion = capturando.value
  if (!accion) return
  e.preventDefault()
  e.stopImmediatePropagation()
  if (e.isComposing || e.repeat) return
  if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) return cancelarCaptura()
  const atajo = armarAtajoWindows(e)
  if (atajo === null) return
  soltar()
  const r = revisar(accion, atajo)
  if (typeof r === 'object') {
    errorAt.value = { accion, texto: r.error }
    return
  }
  errorAt.value = null
  if (r === 'enviar') void pedir(accion, atajo)
}

function aplicarElegido() {
  const accion = capturando.value
  if (!accion) return
  const r = revisar(accion, armarAtajoElegido(mods.value, teclaElegida.value))
  if (typeof r === 'object') {
    errorAt.value = { accion, texto: r.error }
    return
  }
  const atajo = armarAtajoElegido(mods.value, teclaElegida.value)
  errorAt.value = null
  soltar()
  enfocar(accion)
  if (r === 'enviar') void pedir(accion, atajo)
}

onMounted(() => void cargarAtajosPc())
onBeforeUnmount(soltar)
</script>

<template>
  <div ref="raiz" class="ui-card at-grupo" :class="{ desk: desktop }">
    <h3>{{ t('ajustes.atajosPc.titulo') }}</h3>
    <p v-if="!atajosPc.conectada" class="at-aviso" role="status">{{ t('ajustes.atajosPc.sinPc') }}</p>
    <ul v-if="atajosPc.atajos">
      <li v-for="f in atajosPc.atajos" :key="f.accion" class="atajo">
        <span v-if="capturando === f.accion" class="at-keys at-captura" role="status">{{ t('ajustes.atajos.capturando') }}</span>
        <span v-else class="at-keys">
          <template v-for="(p, k) in partes(f.atajo)" :key="k">
            <kbd v-if="p.tecla">{{ p.txt }}</kbd>
            <span v-else class="at-plus" aria-hidden="true">{{ p.txt }}</span>
          </template>
        </span>
        <span class="at-txt">{{ t(`ajustes.atajosPc.accion.${f.accion}`) }}
          <small v-if="f.ocupado">{{ t('ajustes.atajosPc.ocupadoAhora') }}</small>
          <small v-if="pendiente === f.accion" role="status">{{ t('ajustes.atajosPc.esperando') }}</small>
          <small v-if="errorAt?.accion === f.accion" class="at-error" role="alert">{{ errorAt.texto }}</small>
        </span>
        <span class="at-acc">
          <button v-if="capturando === f.accion && !armando" type="button" class="btn btn-ghost btn-sm" data-sin-teclado @click="abrirPanel">{{ t('ajustes.atajosPc.sinTeclado') }}</button>
          <button v-if="capturando === f.accion" type="button" class="btn btn-ghost btn-sm" :data-atajo="f.accion" @click="cancelarCaptura">{{ t('comun.cancelar') }}</button>
          <button v-else type="button" class="btn btn-ghost btn-sm" :data-atajo="f.accion" :disabled="!atajosPc.conectada || pendiente === f.accion" :aria-label="t('ajustes.atajos.cambiarDe', { que: t(`ajustes.atajosPc.accion.${f.accion}`) })" @click="empezarCaptura(f.accion)">{{ t('ajustes.atajos.cambiar') }}</button>
          <button v-if="f.atajo !== f.defecto && capturando !== f.accion" type="button" class="btn btn-ghost btn-sm" :disabled="!atajosPc.conectada || pendiente === f.accion" :aria-label="t('ajustes.atajos.originalDe', { que: t(`ajustes.atajosPc.accion.${f.accion}`) })" @click="pedir(f.accion, f.defecto)">{{ t('ajustes.atajos.original') }}</button>
        </span>
        <div v-if="capturando === f.accion && armando" class="at-armar" role="group" :aria-label="t('ajustes.atajosPc.armarGrupo', { que: t(`ajustes.atajosPc.accion.${f.accion}`) })" @keydown.esc.stop.prevent="cancelarCaptura">
          <button v-for="m in MODIFICADORES" :key="m.id" type="button" class="at-mod" :aria-pressed="mods[m.id]" @click="mods[m.id] = !mods[m.id]">{{ m.txt }}</button>
          <select v-model="teclaElegida" class="at-tecla" :aria-label="t('ajustes.atajosPc.armarTecla')">
            <option value="" disabled>{{ t('ajustes.atajosPc.armarElegir') }}</option>
            <option v-for="c in TECLAS_ELEGIBLES" :key="c" :value="c">{{ nombreCodigo(c) }}</option>
          </select>
          <button type="button" class="btn btn-sm at-aplicar" data-armar-aplicar @click="aplicarElegido">{{ t('ajustes.atajosPc.armarAplicar') }}</button>
          <button type="button" class="btn btn-ghost btn-sm" data-armar-cancelar @click="cancelarCaptura">{{ t('comun.cancelar') }}</button>
        </div>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.at-grupo { padding: 14px 18px 6px; }
.at-grupo h3 { margin: 0 0 4px; font-size: var(--t-sm); font-weight: 620; letter-spacing: 0.01em; color: var(--text-4); }
.at-grupo ul { list-style: none; margin: 0; padding: 0; }
.at-aviso { margin: 4px 0 10px; font-size: var(--t-sm); color: var(--text-3); }
.atajo { display: flex; flex-direction: column; gap: 6px; padding: 12px 0; }
.atajo + .atajo { border-top: 1px solid var(--line); }
.at-keys { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.at-plus { font-size: var(--t-sm); color: var(--text-4); }
kbd { display: inline-grid; place-items: center; min-width: 24px; height: 24px; padding: 0 7px; border-radius: var(--r-xs); font: 600 12px/1 var(--font-mono); color: var(--text-2); background: var(--keycap); box-shadow: var(--sombra-aro); }
.at-txt { display: grid; gap: 2px; font-size: var(--t-lg); color: var(--text); }
.at-txt small { font-size: var(--t-sm); color: var(--text-4); }
.at-captura { font-size: var(--t-md); color: var(--accent); }
.at-error { color: var(--danger) !important; }
.at-acc { display: flex; flex-wrap: wrap; gap: 8px; }
.at-armar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.at-mod, .at-tecla, .at-armar .btn { min-height: 44px; touch-action: manipulation; }
.at-mod { min-width: 64px; padding: 0 14px; border: 0; border-radius: var(--r-xs); font: 600 var(--t-md) var(--font-mono); color: var(--text-2); background: var(--keycap); box-shadow: var(--sombra-aro); cursor: pointer; transition: background-color 150ms ease-out, color 150ms ease-out, scale 150ms ease-out; }
.at-mod:active { scale: 0.96; }
.at-mod[aria-pressed='true'] { color: var(--accent); outline: 2px solid var(--accent); outline-offset: -2px; }
.at-mod:focus-visible, .at-tecla:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.at-tecla { min-width: 120px; padding: 0 10px; font-size: 16px; color: var(--text); background: var(--keycap); border: 0; border-radius: var(--r-xs); box-shadow: var(--sombra-aro); }
@media (prefers-reduced-motion: reduce) { .at-mod { transition: none; } }
.desk .atajo { flex-direction: row; flex-wrap: wrap; align-items: center; gap: 20px; }
.desk .at-armar { flex: 1 1 100%; }
.desk .at-txt { flex: 1; }
.desk .at-acc { flex: none; justify-content: flex-end; }
.desk .at-keys { flex: none; width: 240px; }
</style>
