<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { t } from '../i18n'
import { useFocusTrap } from '../lib/focusTrap'
import { useSheetSwipe } from '../lib/useSheetSwipe'
import { useKeyboard } from '../lib/keyboard'
import { ApiError, type ConfianzaPreparar } from '../api/types'
import { boardState, getTerminalesCarpetas, postTerminalesNueva, postTerminalesNuevaTarea, postTerminalesNuevaTareaConfiar } from '../state/app'
import { useListoPanel } from '../lib/listoPanel'
import { capturandoAtajo, comboDe, etiquetaDe } from '../state/atajosEstado'
import ListoOverlay from './ListoOverlay.vue'
import {
  armarCuerpoNueva,
  armarCuerpoTarea,
  carpetaSugerida,
  esAtajoEnviar,
  filtrarCarpetas,
  guardarModo,
  guardarUltimoRepo,
  idOperacionNueva,
  leerModo,
  leerUltimoRepo,
  MAX_TAREA,
  MAX_NOTA_TICKET,
  placeholderNombre,
  repoInicial,
  sesionesDelRepo,
  separarCopias,
  soloRepos,
  validarNombreNueva,
  ramaDeTicket,
  validarRamaNueva,
  validarTarea,
  validarTicket,
  type CarpetaItem,
  type GrupoItem,
  type ModoNueva,
  type TipoNueva,
} from '../lib/nuevaTerminal'
import { gsap, haptic, isSoft, useGsap } from '../motion'
import Icon from './Icon.vue'

const props = defineProps<{ open: boolean; grupoInicial?: string; tareaInicial?: string }>()
const emit = defineEmits<{ close: [] }>()
const atajoTexto = computed(() => etiquetaDe('crear-terminal').replace(' ', '+'))
const { run } = useGsap()
const kb = useKeyboard()
const panel = ref<HTMLElement | null>(null)
const { onKeydown } = useFocusTrap(panel, () => props.open, { onEscape: () => emit('close') })
useSheetSwipe(panel, () => emit('close'))
const layout = computed(() => (kb.open.value && kb.height.value ? { height: `${kb.height.value}px`, top: `${kb.top.value}px` } : undefined))

const carpetas = ref<CarpetaItem[]>([])
const grupos = ref<GrupoItem[]>([])
const grupoId = ref('')
const cargando = ref(false)
const error = ref('')
const busqueda = ref('')
const carpetaRuta = ref('')
const tipo = ref<TipoNueva>('shell')
const modo = ref<ModoNueva>('terminal')
const tarea = ref('')
const ticket = ref('')
const rama = ref('')
const masOpciones = ref(false)
const partir = ref<'defecto' | 'mi_rama'>('defecto')
const basePane = ref('')
const nombre = ref('')
const opId = ref('')
const abriendo = ref(false)
const pideConfianza = ref<ConfianzaPreparar | null>(null)
const avisoPuertos = ref(false)
const cierre = () => emit('close')
const { listo: listoPantalla, listoTxt, mostrarListo } = useListoPanel(cierre)

const carpetaSel = computed(() => carpetas.value.find((c) => c.ruta === carpetaRuta.value) ?? null)
const listado = computed(() => separarCopias(filtrarCarpetas(carpetas.value, busqueda.value)))
const mostrarBuscador = computed(() => carpetas.value.length > 8)
const mostrarGrupos = computed(() => grupos.value.length > 0)
const errNombre = computed(() => validarNombreNueva(nombre.value))
const listoTerminal = computed(() => !!carpetaSel.value && !errNombre.value && !abriendo.value)
const repos = computed(() => soloRepos(carpetas.value))
const reposListado = computed(() => filtrarCarpetas(repos.value, busqueda.value))
const mostrarBuscadorRepos = computed(() => repos.value.length > 8)
const errTicket = computed(() => validarTicket(ticket.value))
const ramaTicket = computed(() => ramaDeTicket(ticket.value))
const errTarea = computed(() => (tarea.value ? validarTarea(tarea.value, ticket.value) : ''))
const errRama = computed(() => validarRamaNueva(rama.value))
const sesionesRepo = computed(() => (carpetaSel.value ? sesionesDelRepo(boardState.value.board?.workspaces, carpetaSel.value.real ?? carpetaSel.value.ruta) : []))
const usaSesion = computed(() => partir.value === 'mi_rama' && !ramaTicket.value)
const listoTarea = computed(() => (!usaSesion.value || !!basePane.value) && !!carpetaSel.value && !errTicket.value && !validarTarea(tarea.value, ticket.value) && !errNombre.value && !errRama.value && !abriendo.value)
const listo = computed(() => (modo.value === 'tarea' ? listoTarea.value : listoTerminal.value))
const phNombre = computed(() => placeholderNombre(carpetaSel.value))

const msg = (e: unknown, f: string) => (e instanceof ApiError ? e.message : f)

watch(
  () => props.open,
  async (on) => {
    if (!on) return
    error.value = busqueda.value = nombre.value = tarea.value = rama.value = ticket.value = ''
    pideConfianza.value = null
    avisoPuertos.value = false
    masOpciones.value = false
    partir.value = 'defecto'
    basePane.value = ''
    const conBrief = props.tareaInicial !== undefined
    modo.value = conBrief ? 'tarea' : props.grupoInicial ? 'terminal' : leerModo()
    if (conBrief) tarea.value = props.tareaInicial!.slice(0, MAX_TAREA)
    carpetaRuta.value = ''
    grupoId.value = ''
    tipo.value = 'shell'
    opId.value = idOperacionNueva()
    cargando.value = true
    try {
      const data = await getTerminalesCarpetas()
      carpetas.value = data.carpetas
      grupos.value = data.grupos ?? []
      if (props.grupoInicial && grupos.value.some((g) => g.id === props.grupoInicial)) grupoId.value = props.grupoInicial
      if (modo.value === 'tarea' && !conBrief) elegirRepoInicial()
    } catch (e) {
      error.value = msg(e, t('hojas.nueva.noLeer'))
    } finally {
      cargando.value = false
    }
  },
)

function elegirRepoInicial() {
  if (carpetaSel.value && carpetaSel.value.repo) return
  carpetaRuta.value = repoInicial(repos.value, leerUltimoRepo(), null)?.ruta ?? ''
}

function cambiarModo(m: ModoNueva) {
  if (modo.value === m) return
  modo.value = m
  guardarModo(m)
  error.value = busqueda.value = ''
  if (m === 'tarea') elegirRepoInicial()
}

watch(carpetaRuta, () => {
  if (!sesionesRepo.value.some((x) => x.pane_id === basePane.value)) basePane.value = ''
})

watch(grupoId, (id) => {
  if (!id) return
  const sug = carpetaSugerida(id, grupos.value, carpetas.value)
  if (sug) carpetaRuta.value = sug.ruta
})

function textoListoTarea(r: Awaited<ReturnType<typeof postTerminalesNuevaTarea>>) {
  if (r.pegado === false) return t('hojas.nueva.tareaPegar')
  const p = r.preparar
  if (!p) return t('hojas.nueva.tareaAbierta')
  const n = p.copiados.length
  const partes = [
    n ? t('hojas.nueva.archivosCopiados', { n }, n) : '',
    p.puerto !== null ? t('hojas.nueva.puertos', { p: `${p.puerto}${p.puertos > 1 ? `–${p.puerto + p.puertos - 1}` : ''}` }, p.puertos) : '',
  ].filter(Boolean)
  return partes.length ? t('hojas.nueva.tareaAbiertaCon', { partes: partes.join(', ') }) : t('hojas.nueva.tareaAbierta')
}

async function enviarTarea() {
  if (!carpetaSel.value) return
  abriendo.value = true
  error.value = ''
  try {
    const r = await postTerminalesNuevaTarea(armarCuerpoTarea(carpetaSel.value, tarea.value, nombre.value, rama.value, opId.value, ticket.value, grupoId.value, usaSesion.value ? basePane.value : ''))
    guardarUltimoRepo(carpetaSel.value.ruta)
    if (r.preparar?.puertos_fijos) avisoPuertos.value = true
    mostrarListo(textoListoTarea(r))
  } catch (e) {
    if (e instanceof ApiError && e.codigo === 'requiere_confianza' && e.confianza) pideConfianza.value = e.confianza
    else error.value = msg(e, t('hojas.nueva.noAbrirTarea'))
  } finally {
    abriendo.value = false
  }
}

async function abrirTarea() {
  if (!listoTarea.value || !carpetaSel.value) return
  haptic([8, 30, 8])
  await enviarTarea()
}

async function confiarYAbrir() {
  const c = pideConfianza.value
  if (!c || abriendo.value) return
  abriendo.value = true
  try {
    await postTerminalesNuevaTareaConfiar({
      repo: c.repo, setup_sha256: c.setup_sha256, script_sha256: c.script_sha256,
      ...(/^[0-9a-f]{40}$/.test(c.base) ? { base: c.base } : {}),
    })
  } catch (e) {
    error.value = msg(e, t('hojas.nueva.noConfianza'))
    pideConfianza.value = null
    abriendo.value = false
    return
  }
  pideConfianza.value = null
  abriendo.value = false
  await enviarTarea()
}

function noConfiar() {
  pideConfianza.value = null
}

function onTareaKeydown(e: KeyboardEvent) {
  if (capturandoAtajo.value || !esAtajoEnviar(e, comboDe('crear-terminal'))) return
  e.preventDefault()
  void abrirTarea()
}

async function abrir() {
  if (modo.value === 'tarea') return abrirTarea()
  if (!listo.value || !carpetaSel.value) return
  haptic([8, 30, 8])
  abriendo.value = true
  error.value = ''
  try {
    await postTerminalesNueva(armarCuerpoNueva(carpetaSel.value, tipo.value, nombre.value, opId.value, grupoId.value || null))
    mostrarListo(tipo.value === 'claude' ? t('hojas.nueva.claudeAbierto') : t('hojas.nueva.terminalAbierta'))
  } catch (e) {
    error.value = msg(e, t('hojas.nueva.noAbrirla'))
  } finally {
    abriendo.value = false
  }
}

function onEnter(el: Element, done: () => void) {
  if (isSoft()) return void run(() => gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: 0.2, onComplete: done }))
  run(() => {
    const tl = gsap.timeline({ onComplete: done })
    tl.fromTo(el.querySelector('.sheet-scrim'), { opacity: 0 }, { opacity: 1, duration: 0.3 }, 0)
    tl.fromTo(el.querySelector('.cs-panel'), { yPercent: 100 }, { yPercent: 0, duration: 0.6, ease: 'expo.out' }, 0)
  })
}
function onLeave(el: Element, done: () => void) {
  if (isSoft()) return void run(() => gsap.to(el, { opacity: 0, duration: 0.15, onComplete: done }))
  run(() => {
    const tl = gsap.timeline({ onComplete: done })
    tl.to(el.querySelector('.sheet-scrim'), { opacity: 0, duration: 0.22 }, 0)
    tl.to(el.querySelector('.cs-panel'), { yPercent: 100, duration: 0.3, ease: 'power3.in' }, 0)
  })
}
</script>

<template>
  <Teleport to="body">
    <Transition :css="false" @enter="onEnter" @leave="onLeave">
      <div v-if="open" class="sheet-root cs" :style="layout" @keydown="onKeydown">
        <div class="sheet-scrim cs-back" @click="emit('close')" />
        <form ref="panel" class="sheet-panel cs-panel" role="dialog" aria-modal="true" aria-labelledby="nt-title" @submit.prevent="abrir">
          <i class="sheet-grip grip" aria-hidden="true" />
          <div class="sheet-stagger cs-stagger">
            <h2 id="nt-title" class="sheet-title title"><Icon name="terminal" :size="18" /> {{ modo === 'tarea' ? t('hojas.nueva.tituloTarea') : t('hojas.nueva.tituloTerminal') }}</h2>

            <span class="seg modo" role="group" :aria-label="t('hojas.nueva.queAbrir')">
              <button type="button" :aria-pressed="modo === 'terminal'" @click="cambiarModo('terminal')">{{ t('hojas.nueva.terminal') }}</button>
              <button type="button" :aria-pressed="modo === 'tarea'" @click="cambiarModo('tarea')">{{ t('hojas.nueva.tituloTarea') }}</button>
            </span>

            <label v-if="mostrarGrupos" class="field">
              <span>{{ t('hojas.nueva.grupo') }}</span>
              <select v-model="grupoId" class="sel">
                <option value="">{{ t('hojas.nueva.nuevo') }}</option>
                <option v-for="g in grupos" :key="g.id" :value="g.id">{{ g.nombre }}</option>
              </select>
            </label>

            <template v-if="modo === 'tarea'">
              <label v-if="mostrarBuscadorRepos" class="field">
                <span>{{ t('hojas.nueva.buscarRepo') }}</span>
                <input v-model="busqueda" type="search" autocomplete="off" spellcheck="false" :placeholder="t('hojas.nueva.nombreORuta')" />
              </label>

              <div class="field">
                <span>{{ t('hojas.nueva.repo') }}</span>
                <div v-if="cargando" class="st"><span class="spin" aria-hidden="true" /> {{ t('hojas.nueva.cargando') }}</div>
                <p v-else-if="!repos.length" class="st">{{ t('hojas.nueva.sinRepos') }}</p>
                <div v-else class="pick" role="listbox" :aria-label="t('hojas.nueva.repo')">
                  <button
                    v-for="c in reposListado"
                    :key="c.ruta"
                    type="button"
                    class="carp"
                    :class="{ on: carpetaRuta === c.ruta }"
                    :aria-pressed="carpetaRuta === c.ruta"
                    @click="carpetaRuta = c.ruta"
                  >
                    <span class="nom">{{ c.nombre }}</span>
                    <span class="ruta mono">{{ c.ruta }}</span>
                  </button>
                </div>
              </div>

              <div v-if="!ramaTicket" class="field">
                <span>{{ t('hojas.nueva.partirDe') }}</span>
                <span class="seg" role="group" :aria-label="t('hojas.nueva.desdeDonde')">
                  <button type="button" :aria-pressed="partir === 'defecto'" @click="partir = 'defecto'">{{ t('hojas.nueva.ramaDefecto') }}</button>
                  <button type="button" :aria-pressed="partir === 'mi_rama'" @click="partir = 'mi_rama'">{{ t('hojas.nueva.ramaSesion') }}</button>
                </span>
                <template v-if="partir === 'mi_rama'">
                  <p v-if="!sesionesRepo.length" class="st">{{ t('hojas.nueva.sinSesiones') }}</p>
                  <div v-else class="pick" role="listbox" :aria-label="t('hojas.nueva.sesionBase')">
                    <button
                      v-for="x in sesionesRepo"
                      :key="x.pane_id"
                      type="button"
                      class="carp"
                      :class="{ on: basePane === x.pane_id }"
                      :aria-pressed="basePane === x.pane_id"
                      @click="basePane = x.pane_id"
                    >
                      <span class="nom">{{ x.nombre }}</span>
                      <span class="ruta mono">{{ x.pane_id }}</span>
                    </button>
                  </div>
                  <span class="hint">{{ t('hojas.nueva.hintSesion') }}</span>
                </template>
              </div>

              <label class="field">
                <span>{{ t('hojas.nueva.ticket') }} <i>{{ t('hojas.nueva.opcional') }}</i></span>
                <input
                  :value="ticket"
                  class="ticket"
                  maxlength="20"
                  :disabled="usaSesion"
                  inputmode="text"
                  autocapitalize="characters"
                  autocomplete="off"
                  spellcheck="false"
                  placeholder="ABC-123"
                  data-i18n-ignorar
                  @input="ticket = ($event.target as HTMLInputElement).value.toUpperCase()"
                />
                <span v-if="errTicket" class="warn">{{ errTicket }}</span>
                <span v-else-if="ramaTicket" class="hint">{{ t('hojas.nueva.hintTicket') }}</span>
              </label>

              <label class="field">
                <span>{{ ramaTicket ? t('hojas.nueva.notaClaude') : t('hojas.nueva.queHacer') }}</span>
                <textarea
                  v-model="tarea"
                  class="tarea"
                  rows="5"
                  :maxlength="ramaTicket ? MAX_NOTA_TICKET : MAX_TAREA"
                  :placeholder="ramaTicket ? t('hojas.nueva.phNota', { atajo: atajoTexto }) : t('hojas.nueva.phTarea', { atajo: atajoTexto })"
                  spellcheck="true"
                  @keydown="onTareaKeydown"
                />
                <span v-if="errTarea" class="warn">{{ errTarea }}</span>
              </label>

              <details class="mas" :open="masOpciones" @toggle="masOpciones = ($event.target as HTMLDetailsElement).open">
                <summary>{{ t('hojas.nueva.masOpciones') }}</summary>
                <label class="field">
                  <span>{{ t('hojas.nueva.nombrePestana') }} <i>{{ t('hojas.nueva.opcional') }}</i></span>
                  <input v-model="nombre" maxlength="60" :placeholder="t('hojas.nueva.phPestana')" autocomplete="off" spellcheck="false" />
                  <span v-if="errNombre" class="warn">{{ errNombre }}</span>
                </label>
                <label class="field">
                  <span>{{ t('hojas.nueva.rama') }} <i>{{ t('hojas.nueva.opcional') }}</i></span>
                  <input v-if="ramaTicket" class="rama" :value="ramaTicket" disabled autocomplete="off" spellcheck="false" />
                  <input v-else v-model="rama" class="rama" maxlength="80" :disabled="usaSesion" :placeholder="usaSesion ? t('hojas.nueva.phRamaSesion') : t('hojas.nueva.phRama')" autocomplete="off" spellcheck="false" />
                  <span v-if="errRama" class="warn">{{ errRama }}</span>
                </label>
                <p class="hint">{{ t('hojas.nueva.hintCopia') }}</p>
              </details>
            </template>

            <template v-else>

            <label v-if="mostrarBuscador" class="field">
              <span>{{ t('hojas.nueva.buscar') }}</span>
              <input v-model="busqueda" type="search" autocomplete="off" spellcheck="false" :placeholder="t('hojas.nueva.nombreORuta')" />
            </label>

            <div class="field">
              <span>{{ t('hojas.nueva.carpeta') }}</span>
              <div v-if="cargando" class="st"><span class="spin" aria-hidden="true" /> {{ t('hojas.nueva.cargando') }}</div>
              <div v-else class="pick" role="listbox" :aria-label="t('hojas.nueva.carpeta')">
                <button
                  v-for="c in listado.propias"
                  :key="c.ruta"
                  type="button"
                  class="carp"
                  :class="{ on: carpetaRuta === c.ruta }"
                  :aria-pressed="carpetaRuta === c.ruta"
                  @click="carpetaRuta = c.ruta"
                >
                  <span class="nom">{{ c.nombre }}</span>
                  <span class="ruta mono">{{ c.ruta }}</span>
                </button>
                <p v-if="listado.copias.length" class="sub">{{ t('hojas.nueva.copias') }}</p>
                <button
                  v-for="c in listado.copias"
                  :key="c.ruta"
                  type="button"
                  class="carp"
                  :class="{ on: carpetaRuta === c.ruta }"
                  :aria-pressed="carpetaRuta === c.ruta"
                  @click="carpetaRuta = c.ruta"
                >
                  <span class="nom">{{ c.nombre }}</span>
                  <span class="ruta mono">{{ c.ruta }}</span>
                </button>
              </div>
            </div>

            <div class="field">
              <span>{{ t('hojas.nueva.tipo') }}</span>
              <span class="seg" role="group" :aria-label="t('hojas.nueva.tipoTerminal')">
                <button type="button" :aria-pressed="tipo === 'shell'" @click="tipo = 'shell'">{{ t('hojas.nueva.terminal') }}</button>
                <button type="button" :aria-pressed="tipo === 'claude'" @click="tipo = 'claude'" data-i18n-ignorar>Claude</button>
              </span>
            </div>

            <label class="field">
              <span>{{ t('hojas.nueva.nombre') }} <i>{{ t('hojas.nueva.opcional') }}</i></span>
              <input v-model="nombre" maxlength="60" :placeholder="phNombre" autocomplete="off" spellcheck="false" />
              <span v-if="errNombre" class="warn">{{ errNombre }}</span>
            </label>
            </template>

            <section v-if="pideConfianza" class="conf" role="alertdialog" aria-labelledby="nt-conf" aria-describedby="nt-conf-d">
              <h3 id="nt-conf" class="conf-t"><Icon name="warn" :size="14" /> {{ t('hojas.nueva.confTitulo') }}</h3>
              <p id="nt-conf-d" class="hint">{{ t('hojas.nueva.confNota') }}</p>
              <p v-if="pideConfianza.copiar.length" class="hint">{{ t('hojas.nueva.confCopia') }} <span class="mono">{{ pideConfianza.copiar.join(', ') }}</span></p>
              <p v-if="pideConfianza.puertos" class="hint">{{ t('hojas.nueva.confPuertos', { n: pideConfianza.puertos }, pideConfianza.puertos) }}</p>
              <span class="conf-n" data-i18n-ignorar>setup.toml</span>
              <pre class="conf-pre mono" tabindex="0">{{ pideConfianza.setup_toml }}</pre>
              <template v-if="pideConfianza.script">
                <span class="conf-n">{{ t('hojas.nueva.confScript', { script: pideConfianza.script }) }}</span>
                <pre class="conf-pre mono" tabindex="0">{{ pideConfianza.script_contenido }}</pre>
              </template>
              <div class="actions">
                <button type="button" class="btn btn-primary" :disabled="abriendo" @click="confiarYAbrir">{{ t('hojas.nueva.confiar') }}</button>
                <button type="button" class="btn btn-ghost" :disabled="abriendo" @click="noConfiar">{{ t('comun.cancelar') }}</button>
              </div>
            </section>

            <p v-if="avisoPuertos" class="hint" role="status">{{ t('hojas.nueva.avisoPuertos') }}</p>

            <p v-if="error" class="problem" role="alert"><Icon name="warn" :size="14" /> <span>{{ error }}</span></p>

            <div class="sheet-actions actions">
              <button type="submit" class="btn btn-primary" :class="{ spinning: abriendo }" :disabled="!listo" :aria-busy="abriendo">
                <span v-if="abriendo" class="spin" aria-hidden="true" />{{ abriendo ? t('hojas.nueva.abriendo') : modo === 'tarea' ? t('hojas.nueva.abrirTarea') : t('hojas.nueva.abrir') }}
              </button>
              <button type="button" class="btn btn-ghost" :disabled="abriendo" @click="emit('close')">{{ t('comun.cancelar') }}</button>
            </div>
          </div>
          <ListoOverlay :visible="listoPantalla" :texto="listoTxt" />
        </form>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.cs { z-index: var(--z-hoja-2); }
.cs-panel { position: relative; max-height: 94dvh; touch-action: pan-y; }
.cs-stagger { gap: 14px; }
.title { display: flex; align-items: center; gap: 8px; }
.title :deep(svg) { color: var(--accent); }
.field { display: grid; gap: 6px; min-width: 0; }
.field > span { font-size: var(--t-sm); font-weight: 600; color: var(--text-3); }
.field i { font-style: normal; font-weight: 500; color: var(--text-4); }
input,
.sel { width: 100%; min-width: 0; height: 44px; padding: 0 12px; border-radius: var(--r-12); font: inherit; font-size: var(--t-lg); color: var(--text); background: var(--bg-2); border: 1px solid var(--line-2); outline: none; }
input.ticket { font-size: 16px; text-transform: uppercase; }
input:disabled { color: var(--text-3); opacity: 0.8; }
input:focus,
.sel:focus { border-color: var(--accent); box-shadow: var(--sombra-foco); }
.pick { display: grid; gap: 6px; max-height: min(40dvh, 280px); overflow-y: auto; }
.carp { display: grid; gap: 2px; text-align: left; padding: 10px 12px; border-radius: var(--r-12); font: inherit; color: var(--text-2); background: var(--surface-2); box-shadow: var(--sombra-aro); cursor: pointer; transition: background 0.2s, box-shadow 0.2s; }
.carp.on { color: var(--text); background: var(--accent-soft); box-shadow: var(--sombra-aro-accent); }
.nom { font-size: var(--t-lg); font-weight: 600; }
.ruta { font-size: var(--t-sm); color: var(--text-4); }
.seg { display: inline-flex; padding: 2px; gap: 2px; border-radius: var(--r-md); background: var(--bg-2); border: 1px solid var(--line-2); }
.seg button { padding: 6px 14px; border: 0; border-radius: var(--r-7); font: inherit; font-size: var(--t-md); font-weight: 600; color: var(--text-3); background: transparent; cursor: pointer; }
.seg button[aria-pressed='true'] { color: var(--text); background: var(--surface); box-shadow: 0 1px 2px rgb(0 0 0 / 0.12); }
.modo { justify-self: start; }
.tarea { width: 100%; min-width: 0; padding: 10px 12px; border-radius: var(--r-12); font: inherit; font-size: var(--t-lg); line-height: 1.4; color: var(--text); background: var(--bg-2); border: 1px solid var(--line-2); outline: none; resize: vertical; min-height: 110px; }
.tarea:focus { border-color: var(--accent); box-shadow: var(--sombra-foco); }
.mas { display: grid; gap: 12px; }
.mas summary { cursor: pointer; font-size: var(--t-md); font-weight: 600; color: var(--text-3); }
.mas[open] summary { margin-bottom: 4px; }
.hint { margin: 0; font-size: var(--t-sm); color: var(--text-4); }
.sub { margin: 6px 0 0; font-size: var(--t-sm); font-weight: 600; color: var(--text-3); }
.st { display: inline-flex; align-items: center; gap: 6px; font-size: var(--t-md); color: var(--text-3); }
.warn { font-size: var(--t-sm); color: var(--st-blocked); }
.problem { display: flex; align-items: flex-start; gap: 8px; margin: 0; padding: 9px 12px; border-radius: var(--r-md); font-size: var(--t-md); color: var(--danger); background: var(--danger-soft); border: 1px solid color-mix(in srgb, var(--danger) 40%, transparent); }
.conf { display: grid; gap: 8px; padding: 12px; border-radius: var(--r-md); background: var(--surface-2); box-shadow: var(--sombra-aro-accent); min-width: 0; }
.conf-t { display: flex; align-items: center; gap: 6px; margin: 0; font-size: var(--t-lg); }
.conf-n { font-size: var(--t-sm); font-weight: 600; color: var(--text-3); overflow-wrap: anywhere; }
.conf-pre { margin: 0; padding: 10px 12px; max-height: 30dvh; overflow: auto; overscroll-behavior: contain; border-radius: var(--r-12); font-size: var(--t-sm); line-height: 1.45; color: var(--text-2); background: var(--bg-2); border: 1px solid var(--line-2); white-space: pre-wrap; overflow-wrap: anywhere; }
.actions { display: flex; flex-direction: column-reverse; gap: 8px; }
@media (min-width: 640px) { .actions .btn { flex: 1; } }
</style>
