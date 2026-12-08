<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { Programa } from '../api/programadasApi'
import { localeIntl, t } from '../i18n'
import { useFocusTrap } from '../lib/focusTrap'
import { cuandoTexto, estadoCorrida, etiquetaAgente, formDesdeAgente, obreraNoDisponible, proximaTexto } from '../lib/tareas'
import { desktop } from '../lib/viewport'
import { alternarPausa, borrar, cargarTareas, closeTareas, correr, interruptor, soltarTareas, tareas } from '../state/tareas'
import { irAPane } from '../state/irAPane'
import { borrarConDeshacer } from '../state/avisoAccion'
import { estaOculto, mostrar, ocultar } from '../state/ocultos'
import Icon from './Icon.vue'
import InlineAlert from './InlineAlert.vue'
import TareaForm from './TareaForm.vue'
import TrabajadoresCursor from './TrabajadoresCursor.vue'
import TerminalPinSheet from './TerminalPinSheet.vue'
import ViewFrame from './ViewFrame.vue'

const frame = ref<{ $el: HTMLElement } | null>(null)
const panel = computed(() => frame.value?.$el ?? null)
const backBtn = ref<HTMLButtonElement | null>(null)
const formAbierto = ref(false)
const editando = ref<Programa | null>(null)
const pinAbierto = ref(false)

const { onKeydown } = useFocusTrap(panel, () => !formAbierto.value && !pinAbierto.value, { onEscape: closeTareas, initial: () => backBtn.value })

const habilitado = computed(() => tareas.data?.habilitado === true)
const programas = computed(() => (tareas.data?.programas ?? []).filter((p) => !estaOculto('tarea', p.id)))
const disponibles = computed<Record<string, boolean>>(() => tareas.data?.obreras_disponibles ?? {})
const hayObrera = computed(() => Object.values(disponibles.value).some(Boolean))
const hayFondo = computed(() => programas.value.some((p) => formDesdeAgente(p.agente).modo === 'fondo'))
const sinObrera = computed(() => [...new Set(programas.value.map((p) => obreraNoDisponible(formDesdeAgente(p.agente), disponibles.value)).filter(Boolean))])
const bloqueadoHasta = computed(() => (tareas.pinBloqueadoHasta > Date.now() ? tareas.pinBloqueadoHasta : null))
const ahora = computed(() => (tareas.data ? Date.now() / 1000 : 0))

function nueva() {
  editando.value = null
  formAbierto.value = true
}
function editar(p: Programa) {
  editando.value = p
  formAbierto.value = true
}
function tocarInterruptor() {
  if (habilitado.value) void interruptor(false)
  else {
    tareas.pinError = ''
    pinAbierto.value = true
  }
}
async function confirmarPin(pin: string) {
  if (await interruptor(true, pin)) pinAbierto.value = false
}
function pedirBorrar(p: Programa) {
  borrarConDeshacer({
    texto: t('hojas.tareas.borrada'),
    ocultar: () => ocultar('tarea', p.id),
    mostrar: () => mostrar('tarea', p.id),
    borrar: () => borrar(p),
    enfocar: true,
    devolverFoco: () => (backBtn.value ?? panel.value)?.focus(),
  })
}
function irASesion(pane: string) {
  soltarTareas()
  irAPane(pane)
}
const hora = (ts: number | null) => (ts ? new Date(ts * 1000).toLocaleString(localeIntl(), { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '')

function alVolver() {
  if (document.visibilityState === 'visible') void cargarTareas()
}
onMounted(() => {
  void cargarTareas()
  document.addEventListener('visibilitychange', alVolver)
})
onBeforeUnmount(() => document.removeEventListener('visibilitychange', alVolver))
</script>

<template>
  <ViewFrame
    ref="frame"
    class="tv"
    :class="{ desk: desktop }"
    role="dialog"
    aria-modal="true"
    :aria-label="t('hojas.tareas.titulo')"
    tabindex="-1"
    :title="t('hojas.tareas.titulo')"
    sticky-head
    show-back
    :back-icon="desktop ? 'close' : 'back'"
    :back-label="desktop ? t('hojas.tareas.cerrar') : t('hojas.volver')"
    @back="closeTareas"
    @keydown="onKeydown"
  >
    <template #back>
      <button ref="backBtn" type="button" class="btn btn-back btn-icon" :class="{ 'btn-back--wide': desktop }" :aria-label="desktop ? t('hojas.tareas.cerrar') : t('hojas.volver')" @click="closeTareas">
        <Icon :name="desktop ? 'close' : 'back'" :size="18" />
        <span v-if="desktop" class="esc mono" data-i18n-ignorar>Esc</span>
      </button>
    </template>

    <div class="tv-body">
      <InlineAlert v-if="tareas.error && !tareas.data">
        {{ tareas.error }}
        <template #action>
          <button type="button" class="btn btn-ghost hit" data-test="reintentar" @click="cargarTareas">{{ t('hojas.tareas.reintentar') }}</button>
        </template>
      </InlineAlert>
      <p v-else-if="!tareas.data" class="tv-mudo" role="status">{{ t('hojas.tareas.leyendo') }}</p>

      <template v-if="tareas.data">
        <section class="ui-card tv-global" data-test="global">
          <div class="tv-global-txt">
            <strong>{{ habilitado ? t('hojas.tareas.corren') : t('hojas.tareas.apagadas') }}</strong>
            <span class="tv-mudo">{{ habilitado ? t('hojas.tareas.correnNota') : t('hojas.tareas.apagadasNota') }}</span>
          </div>
          <button type="button" class="tv-switch hit" role="switch" :aria-checked="habilitado" :aria-label="t('hojas.tareas.titulo')" :class="{ on: habilitado }" :disabled="tareas.pinBusy" data-test="interruptor" @click="tocarInterruptor"><i /></button>
        </section>
        <InlineAlert v-if="tareas.errorAccion" data-test="error-accion">{{ tareas.errorAccion }}</InlineAlert>
        <InlineAlert v-if="sinObrera.length" data-test="sin-cursor">{{ t('hojas.tareas.sinObrera', { obrera: sinObrera.join(', ') }, sinObrera.length) }}</InlineAlert>

        <section class="tv-sec" aria-labelledby="tv-progs">
          <div class="tv-sec-head">
            <h2 id="tv-progs" class="tv-h">{{ t('hojas.tareas.tareas') }}</h2>
            <div class="tv-acciones">
              <button type="button" class="btn btn-ghost btn-icon hit" :aria-label="t('hojas.tareas.actualizar')" data-test="actualizar" :disabled="tareas.cargando" @click="cargarTareas"><Icon name="refresh" :size="16" /></button>
              <button type="button" class="btn btn-primary hit" data-test="nueva" @click="nueva"><Icon name="plus" :size="14" /> {{ t('hojas.tareas.nueva') }}</button>
            </div>
          </div>
          <p v-if="!programas.length" class="tv-mudo ui-card tv-vacio" data-test="vacio">{{ t('hojas.tareas.vacio') }}</p>
          <ul v-else class="tv-lista">
            <li v-for="p in programas" :key="p.id" class="ui-card tv-prog" :class="{ pausada: p.pausada }" data-test="programa">
              <div class="tv-prog-top">
                <strong class="tv-nombre">{{ p.nombre }}</strong>
                <span class="tv-chip">{{ etiquetaAgente(p.agente) }}</span>
              </div>
              <span class="tv-mudo tv-ruta">{{ p.repo }}</span>
              <span class="tv-mudo">{{ cuandoTexto(p.cuando) }} · <b>{{ proximaTexto(p.proxima, ahora) }}</b></span>
              <div class="tv-botones">
                <button type="button" class="btn btn-ghost hit" data-test="correr" :disabled="tareas.ocupados[p.id]" @click="correr(p)"><Icon name="play" :size="13" /> {{ t('hojas.tareas.correrAhora') }}</button>
                <button type="button" class="btn btn-ghost hit" data-test="pausa" :disabled="tareas.ocupados[p.id]" @click="alternarPausa(p)"><Icon :name="p.pausada ? 'play' : 'pause'" :size="13" /> {{ p.pausada ? t('hojas.tareas.reanudar') : t('hojas.tareas.pausar') }}</button>
                <button type="button" class="btn btn-ghost hit" data-test="editar" @click="editar(p)"><Icon name="pen" :size="13" /> {{ t('hojas.tareas.editar') }}</button>
                <button type="button" class="btn btn-ghost hit" data-test="borrar" :disabled="tareas.ocupados[p.id]" @click="pedirBorrar(p)"><Icon name="trash" :size="13" /> {{ t('hojas.tareas.borrar') }}</button>
              </div>
            </li>
          </ul>
        </section>

        <section class="tv-sec" aria-labelledby="tv-hist">
          <h2 id="tv-hist" class="tv-h">{{ t('hojas.tareas.ultimas') }}</h2>
          <p v-if="!tareas.historial.length" class="tv-mudo ui-card tv-vacio" data-test="historial-vacio">{{ t('hojas.tareas.historialVacio') }}</p>
          <ul v-else class="tv-lista ui-card tv-hist">
            <li v-for="c in tareas.historial" :key="c.id" class="tv-corrida" data-test="corrida">
              <span class="tv-estado" :class="c.estado" :title="estadoCorrida(c.estado).etiqueta"><Icon :name="estadoCorrida(c.estado).icono" :size="14" /></span>
              <span class="tv-corrida-txt">
                <strong>{{ c.nombre }}</strong>
                <span class="tv-mudo">{{ estadoCorrida(c.estado).etiqueta }} · {{ hora(c.inicio ?? c.previsto) }}{{ c.manual ? ` · ${t('hojas.tareas.aMano')}` : '' }}</span>
                <span v-if="c.motivo" class="tv-mudo">{{ c.motivo }}</span>
              </span>
              <button v-if="c.pane_id" type="button" class="btn btn-ghost hit" data-test="sesion" @click="irASesion(c.pane_id)">{{ t('hojas.tareas.verSesion') }}</button>
            </li>
          </ul>
        </section>

        <section v-if="hayObrera || hayFondo" class="tv-sec" aria-labelledby="tv-trab">
          <h2 id="tv-trab" class="tv-h">{{ t('hojas.tareas.trabajadores') }}</h2>
          <TrabajadoresCursor />
        </section>
      </template>
    </div>
  </ViewFrame>

  <TareaForm :open="formAbierto" :programa="editando" :disponibles="disponibles" @close="formAbierto = false" />
  <TerminalPinSheet
    :open="pinAbierto"
    :busy="tareas.pinBusy"
    :error="tareas.pinError || null"
    :locked-until="bloqueadoHasta"
    :capa="90"
    :title="t('hojas.tareas.pinTitulo')"
    :note="t('hojas.tareas.pinNota')"
    :cta="t('hojas.tareas.pinCta')"
    @submit="confirmarPin"
    @close="pinAbierto = false"
  />
</template>

<style scoped>
.tv { position: fixed; inset: 0; z-index: var(--z-vista); background-image: radial-gradient(1000px 420px at 0% -10%, var(--accent-soft), transparent 60%); outline: none; overflow: hidden; }
.tv :deep(.vf-body) { flex: 1; min-height: 0; padding: 0; gap: 0; overflow: hidden; }
.tv-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: var(--view-pad-top) var(--gutter) calc(40px + env(safe-area-inset-bottom));
  padding-left: max(var(--gutter), env(safe-area-inset-left));
  padding-right: max(var(--gutter), env(safe-area-inset-right));
  display: grid;
  gap: 18px;
  max-width: var(--read-max);
  width: 100%;
  margin: 0 auto;
  align-content: start;
}
.desk .tv-body { padding-top: 28px; }
.tv-mudo { margin: 0; color: var(--text-3, var(--text-2)); font-size: var(--t-md); overflow-wrap: anywhere; }
.tv-global { padding: 14px; display: flex; align-items: center; gap: 12px; min-width: 0; }
.tv-global-txt { flex: 1; min-width: 0; display: grid; gap: 2px; }
.tv-switch { position: relative; flex: none; width: 46px; height: 28px; border: 0; padding: 0; border-radius: var(--r-pill); background: var(--bg-2); box-shadow: var(--sombra-aro-2); cursor: pointer; transition: background 0.2s; }
.tv-switch i { position: absolute; top: 3px; left: 3px; width: 22px; height: 22px; border-radius: var(--r-circulo); background: var(--text-3); transition: transform 0.2s var(--ease-sheet, ease), background 0.2s; }
.tv-switch.on { background: var(--accent-soft); box-shadow: var(--sombra-aro-accent); }
.tv-switch.on i { transform: translateX(18px); background: var(--accent-fill); box-shadow: var(--sombra-aro-fill); }
.tv-sec { display: grid; gap: 8px; min-width: 0; }
.tv-sec-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.tv-acciones { display: flex; gap: 6px; }
.tv-h { margin: 0; font-family: var(--font-display); font-size: 17px; font-weight: 620; }
.tv-vacio { padding: 14px; }
.tv-lista { list-style: none; margin: 0; padding: 0; display: grid; gap: 10px; min-width: 0; }
.tv-prog { padding: 14px; display: grid; gap: 4px; min-width: 0; }
.tv-prog.pausada .tv-nombre { color: var(--text-3); }
.tv-prog-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; }
.tv-nombre { min-width: 0; overflow-wrap: anywhere; }
.tv-chip { flex: none; font-size: var(--t-xs); font-weight: 600; padding: 2px 8px; border-radius: var(--r-pill); background: var(--accent-soft); color: var(--text-2); }
.tv-ruta { font-size: var(--t-sm); }
.tv-botones { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.tv-hist { gap: 0; }
.tv-corrida { display: flex; align-items: flex-start; gap: 10px; padding: 10px 14px; min-width: 0; }
.tv-corrida + .tv-corrida { border-top: 1px solid var(--line); }
.tv-corrida-txt { flex: 1; min-width: 0; display: grid; gap: 1px; }
.tv-estado { flex: none; width: 24px; height: 24px; border-radius: var(--r-circulo); display: grid; place-items: center; background: var(--bg-2); color: var(--text-3); }
.tv-estado.ok { background: var(--st-done-soft); color: var(--st-done); }
.tv-estado.fallo { background: var(--danger-soft); color: var(--danger); }
.tv-estado.en_curso { color: var(--accent); }
</style>
