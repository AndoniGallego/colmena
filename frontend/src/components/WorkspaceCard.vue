<script lang="ts">
import AvatarAnillo from './AvatarAnillo.vue'
import { estadoAnilloDe } from '../lib/anilloVivo'
import { superaUmbral } from '../lib/geometria'
import { observarFueraDeVista } from '../lib/fueraDeVista'

export { superaUmbral }

/** Cancela el long-press táctil de la manija de tarjeta si hubo movimiento antes de armar el arrastre. */
export function debeCancelarGripHoldPorMovimiento(
  x0: number,
  y0: number,
  x: number,
  y: number,
  arrastreArmado: boolean,
): boolean {
  if (arrastreArmado) return false
  return superaUmbral(x0, y0, x, y)
}

/** Cancela el long-press táctil de pestaña si hubo movimiento antes de armar el arrastre. */
export function debeCancelarPestHoldPorMovimiento(
  x0: number,
  y0: number,
  x: number,
  y: number,
  arrastreArmado: boolean,
): boolean {
  if (arrastreArmado) return false
  return superaUmbral(x0, y0, x, y)
}
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { Agent, Workspace } from '../api/types'
import { t as tr } from '../i18n'
import { boardState } from '../state/app'
import {
  agentEsActivoParaOrden,
  aplicarOrdenPestanas,
  claveGrupoPestanas,
  idDePane,
  moverEnOrden,
  ordenTrasArrastreQuietos,
  estadosDelEspacio,
} from '../lib/order'
import { agentesVisibles } from '../lib/saltos'
import { guardarOrdenPestanas, ordenPestanasGuardado } from '../state/ordenTablero'
import AgentRow from './AgentRow.vue'
import TabLine from './TabLine.vue'
import TerminalGroup from './TerminalGroup.vue'
import Icon from './Icon.vue'
import StatusPill from './StatusPill.vue'
import { openClose } from '../state/cerrar'
import { protectedTabClosable } from '../lib/cerrar'
import { openSessionId } from '../state/session'
import { renombrarTerminal } from '../state/app'
import { armarRenombrar, createLongPress, grupoRenombrable, NOMBRE_MAX, pestanaActiva, pestanaRenombrable } from '../lib/renombrar'
import type { TipoRenombrar } from '../lib/renombrar'
import { desktop } from '../lib/viewport'
import type { Tab } from '../api/types'
import { gsap, haptic, isSoft, useGsap } from '../motion'
import { ocultarNombreTab, tituloTarjeta } from '../lib/cardTitle'
import { estadoDeGrupo } from '../lib/estadoVisual'
import { pillConRetomando } from '../lib/retomando'
import { retomando } from '../state/retomando'
import { claveMadre, type NodoHija } from '../lib/arbolHijas'
import AbejasLinea from './AbejasLinea.vue'
import { tieneAbejas } from '../lib/abejas'

export interface ReorderUi {
  index: number
  total: number
  canUp?: boolean
  canDown?: boolean
  dropBefore?: boolean
  lifting?: boolean
  arming?: boolean
}

export interface PestanaReorderUi {
  index: number
  total: number
  dropBefore?: boolean
  lifting?: boolean
}

const props = defineProps<{
  ws: Workspace
  now: number
  reorder?: ReorderUi | null
  plegada?: boolean
  plegadasErr?: string
  /** 1 a 9 mientras se mantiene Alt (atajo de salto a la tarjeta); 0 si no se muestra. */
  salto?: number
  /** Con Alt y una sesión abierta: numera las sesiones de la tarjeta que la contiene. */
  saltoSesiones?: boolean
  /** El número recién elegido con el atajo: su pastilla hace un pulso miel. */
  saltoElegido?: { modo: 'sesiones' | 'tarjetas'; n: number; seq: number } | null
  /** pane de la reina -> las sesiones que lanzó (se muestran planas como abejas). */
  hijasDe?: ReadonlyMap<string, NodoHija[]>
  /** Claves de las sesiones vivas, para podar las desplegadas que ya no están. */
  vivas?: ReadonlySet<string>
}>()
const sinVivas: ReadonlySet<string> = new Set()
const sinNodos: readonly NodoHija[] = []
const emit = defineEmits<{
  'reorder-key': [delta: -1 | 1]
  'reorder-move': [delta: -1 | 1]
  'grip-down': [e: PointerEvent]
  'grip-cancel-hold': []
  'toggle-plegada': []
  'sumar-pestana': []
}>()

const transitions = computed(() => boardState.value.transitions)
const estado = computed(() => estadoDeGrupo(estadosDelEspacio(props.ws)))
/** Si todas las que esperaban se aprobaron o contestaron desde acá, la cabecera dice «Retomando…» y no «Te necesita». */
const pillWs = computed(() => {
  const e = estado.value
  if (!e) return null
  const esperan = [...props.ws.tabs.flatMap((t) => t.agents), ...(props.ws.ayudantes ?? [])].filter(
    (a) => a.status === 'blocked' || a.asks_user,
  )
  return pillConRetomando({ status: e }, esperan.length > 0 && esperan.every((a) => retomando(a.session_id)))
})
const soloAgent = computed(() => props.ws.tabs.reduce((n, t) => n + t.agents.length, 0) === 1)
/** Con una sola sesión, su avatar-anillo va en la cabecera de la tarjeta (la fila no lo repite). */
const unica = computed(() => (soloAgent.value ? props.ws.tabs.flatMap((t) => t.agents)[0] ?? null : null))
const anilloUnica = computed(() => (unica.value ? estadoAnilloDe(unica.value) : null))
const { run } = useGsap()
const tabLabel = (label: string, i: number) => (label && !/^\d+$/.test(label) ? label : tr('tablero.card.tabN', { n: label || i + 1 }))
const tituloAgente = (ag: Tab['agents'][number], tab: Tab, i: number) =>
  tituloTarjeta(ag.title, ag.doing, tab.label)
const ocultarTab = (tab: Tab, i: number) => {
  if (tab.agents.length !== 1) return false
  const ag = tab.agents[0]!
  return ocultarNombreTab(1, tabLabel(tab.label, i), tituloAgente(ag, tab, i))
}
const tabHere = (tab: Tab) => desktop.value && !!openSessionId.value && tab.agents.some((a) => a.session_id === openSessionId.value)

/** pane_id -> número 1 a 9 de la sesión, solo en la tarjeta abierta y con los números de sesión activos. */
const numerosSesion = computed(() => {
  const mapa: Record<string, number> = {}
  if (!props.saltoSesiones || !openSessionId.value) return mapa
  if (!props.ws.tabs.some((t) => t.agents.some((a) => a.session_id === openSessionId.value))) return mapa
  agentesVisibles(props.ws, ordenPestanasGuardado.value).slice(0, 9).forEach((a, i) => (mapa[a.pane_id] = i + 1))
  return mapa
})

/** Clase del pulso de la pastilla `n` si es la recién elegida; alterna a/b para reiniciar la animación en cada salto. */
function pulsoSalto(modo: 'sesiones' | 'tarjetas', n: number | undefined) {
  const e = props.saltoElegido
  if (!e || !n || e.modo !== modo || e.n !== n) return ''
  return e.seq % 2 ? 'pulso-a' : 'pulso-b'
}

function agentsEnTab(tab: Tab): Agent[] {
  const clave = claveGrupoPestanas(props.ws.id, tab.id)
  const orden = ordenPestanasGuardado.value[clave] ?? []
  return aplicarOrdenPestanas(tab.agents, orden)
}

const wsView = computed(() => ({
  ...props.ws,
  tabs: props.ws.tabs.map((t) => ({ ...t, agents: agentsEnTab(t) })),
}))

const pestCountLabel = computed(() => {
  const n = props.ws.tabs.length
  return tr('tablero.board.pestanas', { n }, n)
})

let cuerpoTween: gsap.core.Tween | null = null
const wsBodyEl = ref<HTMLElement | null>(null)
const omitirAnimPlegado = ref(!!props.plegada)

function onCuerpoEnter(el: Element, done: () => void) {
  const e = el as HTMLElement
  if (omitirAnimPlegado.value || isSoft()) {
    omitirAnimPlegado.value = false
    gsap.set(e, { clearProps: 'height,opacity,overflow' })
    done()
    return
  }
  cuerpoTween?.kill()
  // Alto real medido: al terminar (o si se corta) se suelta para que la fila crezca sola.
  const alto = e.scrollHeight
  const soltar = () => gsap.set(e, { clearProps: 'height,opacity,overflow' })
  gsap.set(e, { height: 0, opacity: 0, overflow: 'hidden' })
  run(() => {
    cuerpoTween = gsap.to(e, {
      height: alto,
      opacity: 1,
      onInterrupt: soltar,
      duration: 0.28,
      ease: 'power2.out',
      onComplete: () => {
        gsap.set(e, { clearProps: 'height,opacity,overflow' })
        cuerpoTween = null
        done()
      },
    })
  })
}

function onCuerpoLeave(el: Element, done: () => void) {
  const e = el as HTMLElement
  if (isSoft()) {
    done()
    return
  }
  cuerpoTween?.kill()
  const h = e.offsetHeight
  gsap.set(e, { height: h, overflow: 'hidden' })
  run(() => {
    cuerpoTween = gsap.to(e, {
      height: 0,
      opacity: 0,
      duration: 0.28,
      ease: 'power2.out',
      onComplete: () => {
        gsap.set(e, { clearProps: 'height,opacity,overflow' })
        cuerpoTween = null
        done()
      },
    })
  })
}

watch(
  () => props.plegada,
  (folded, was) => {
    if (folded === was) return
    cuerpoTween?.kill()
    cuerpoTween = null
    if (wsBodyEl.value) gsap.set(wsBodyEl.value, { clearProps: 'height,opacity,overflow' })
  },
)

const dragTabId = ref<string | null>(null)
const dragFrom = ref<number | null>(null)
const dragOver = ref<number | null>(null)
const pestArmed = ref(false)
const ROOT_DRAG_PEST = 'orq-arrastrando-pestana'
const PEST_GRIP_MS = 360
let pestHold: ReturnType<typeof setTimeout> | undefined
let pestGripX = 0
let pestGripY = 0
let pestStart: { tabId: string; index: number; id: number; el: HTMLElement } | null = null
let pestListeners: (() => void) | null = null

function detachPestDrag() {
  pestListeners?.()
  pestListeners = null
  document.documentElement.classList.remove(ROOT_DRAG_PEST)
  pestStart = null
  pestArmed.value = false
  dragTabId.value = null
  dragFrom.value = null
  dragOver.value = null
}

function pestanaEsActiva(ag: Agent): boolean {
  return agentEsActivoParaOrden(ag)
}

function pestanaRows(tabId: string) {
  return [...(document.querySelectorAll<HTMLElement>(`[data-pest-tab="${tabId}"] .pestana-row`) ?? [])]
}

function indexPestanaAtY(tabId: string, y: number): number {
  const els = pestanaRows(tabId)
  if (!els.length) return 0
  for (let i = 0; i < els.length; i++) {
    const r = els[i]!.getBoundingClientRect()
    if (y < r.top + r.height / 2) return i
  }
  return els.length - 1
}

function manualPestanaIds(tab: Tab): string[] {
  return agentsEnTab(tab).map(idDePane)
}

function commitPestanaOrder(tab: Tab, ids: string[]) {
  void guardarOrdenPestanas(claveGrupoPestanas(props.ws.id, tab.id), ids)
}

function movePestana(tab: Tab, from: number, to: number) {
  if (from === to) return
  const clave = claveGrupoPestanas(props.ws.id, tab.id)
  const visual = moverEnOrden(manualPestanaIds(tab), from, to)
  const esActivo = (id: string) => {
    const ag = tab.agents.find((a) => a.pane_id === id)
    return ag ? pestanaEsActiva(ag) : false
  }
  commitPestanaOrder(tab, ordenTrasArrastreQuietos(visual, esActivo, ordenPestanasGuardado.value[clave] ?? []))
}

function pestanaReorderUi(tab: Tab, index: number): PestanaReorderUi {
  const total = tab.agents.length
  const active = dragTabId.value === tab.id
  return {
    index,
    total,
    dropBefore: active && dragOver.value === index && dragFrom.value !== null && dragFrom.value !== index,
    lifting: active && dragFrom.value === index,
  }
}

function onPestanaReorderKey(tab: Tab, index: number, delta: -1 | 1) {
  const to = index + delta
  if (to < 0 || to >= tab.agents.length) return
  movePestana(tab, index, to)
}

function onPestGripCancelHold() {
  if (pestArmed.value) return
  clearTimeout(pestHold)
}

function onPestGripMove(e: PointerEvent) {
  if (debeCancelarPestHoldPorMovimiento(pestGripX, pestGripY, e.clientX, e.clientY, pestArmed.value)) {
    clearTimeout(pestHold)
  }
}

function onPestTouchStart(e: TouchEvent) {
  if (e.cancelable) e.preventDefault()
}
function onPestTouchMove(e: TouchEvent) {
  if (e.cancelable) e.preventDefault()
}
function onPestGripDown(tab: Tab, index: number, e: PointerEvent) {
  if (e.button !== 0 || tab.agents.length < 2) return
  const ag = tab.agents[index]
  if (ag && pestanaEsActiva(ag)) return
  const el = e.currentTarget as HTMLElement
  if (e.pointerType === 'touch') e.preventDefault()
  const arm = () => {
    pestArmed.value = true
    haptic(8)
    e.preventDefault()
    pestStart = { tabId: tab.id, index, id: e.pointerId, el }
    dragTabId.value = tab.id
    dragFrom.value = index
    dragOver.value = index
    document.documentElement.classList.add(ROOT_DRAG_PEST)
    try {
      el.setPointerCapture(e.pointerId)
    } catch {
      /* captura perdida */
    }
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pestStart?.id) return
      if (ev.cancelable) ev.preventDefault()
      dragOver.value = indexPestanaAtY(tab.id, ev.clientY)
    }
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== pestStart?.id) return
      const from = dragFrom.value
      const to = dragOver.value
      if (el.hasPointerCapture(ev.pointerId)) el.releasePointerCapture(ev.pointerId)
      detachPestDrag()
      if (from !== null && to !== null) movePestana(tab, from, to)
    }
    const cancel = (ev: PointerEvent) => {
      if (ev.pointerId !== pestStart?.id || !pestArmed.value) return
      end(ev)
    }
    const opts = { capture: true }
    window.addEventListener('pointermove', move, opts)
    window.addEventListener('pointerup', end, opts)
    window.addEventListener('pointercancel', cancel, opts)
    pestListeners = () => {
      window.removeEventListener('pointermove', move, opts)
      window.removeEventListener('pointerup', end, opts)
      window.removeEventListener('pointercancel', cancel, opts)
    }
  }
  pestArmed.value = false
  if (e.pointerType === 'touch') {
    pestGripX = e.clientX
    pestGripY = e.clientY
    clearTimeout(pestHold)
    pestHold = setTimeout(arm, PEST_GRIP_MS)
    return
  }
  arm()
}

const wsName = computed(() => props.ws.label || tr('tablero.card.workspaceN', { n: props.ws.number }))
const menu = ref(false)
const menuEl = ref<HTMLElement | null>(null)
let hold: ReturnType<typeof setTimeout> | undefined
let held = false
const cancelHold = () => clearTimeout(hold)
function pressStart(e: PointerEvent) {
  if (props.ws.pinned) return
  const t = e.target as HTMLElement
  if (t.closest('.ws-grip, .pest-grip, .ws-fold, .ws-title-btn, .tab-head, .rename-input')) return
  if (e.pointerType !== 'touch' || t.closest('button, a, [role=button]')) return
  held = false
  hold = setTimeout(() => {
    held = true
    haptic(14)
    menu.value = true
  }, 550)
}
const puedeRenombrarGrupo = computed(() => grupoRenombrable(props.ws))
const editando = ref<{ tipo: TipoRenombrar; id: string; actual: string } | null>(null)
const borrador = ref('')
const renombrarErr = ref('')
let inputEl: HTMLInputElement | null = null
let editCerrada = false
const setInput = (el: unknown) => {
  inputEl = el as HTMLInputElement | null
}
function empezarRenombrar(tipo: TipoRenombrar, id: string, actual: string) {
  menu.value = false
  renombrarErr.value = ''
  editCerrada = false
  editando.value = { tipo, id, actual }
  borrador.value = actual
  void nextTick(() => {
    inputEl?.focus()
    inputEl?.select()
  })
}
function renombrarGrupo() {
  if (!puedeRenombrarGrupo.value) return
  empezarRenombrar('grupo', props.ws.id, props.ws.label)
}
function renombrarPestana(tab: Tab, i: number) {
  if (!pestanaRenombrable(props.ws, tab)) return
  empezarRenombrar('pestana', tab.id, tab.label && !/^\d+$/.test(tab.label) ? tab.label : tabLabel(tab.label, i))
}
function renombrarPestanaActiva() {
  const tabs = props.ws.tabs
  const abierta = tabs.find((t) => tabHere(t))?.id ?? null
  const tab = pestanaActiva(tabs, abierta, boardState.value.board?.focused_tab_id ?? null)
  if (tab) renombrarPestana(tab, tabs.indexOf(tab))
}
function cancelarRenombrar() {
  if (editCerrada) return
  editCerrada = true
  editando.value = null
}
async function guardarRenombrar() {
  const e = editando.value
  if (!e || editCerrada) return
  editCerrada = true
  const body = armarRenombrar(e.tipo, e.id, borrador.value, e.actual)
  editando.value = null
  if (!body) return
  try {
    await renombrarTerminal(body)
  } catch (err) {
    renombrarErr.value = err instanceof Error && err.message ? err.message : tr('tablero.card.errorNombre')
  }
}
function onRenombrarKey(ev: KeyboardEvent) {
  if (ev.key === 'Enter') {
    ev.preventDefault()
    void guardarRenombrar()
  } else if (ev.key === 'Escape') {
    ev.preventDefault()
    ev.stopPropagation()
    cancelarRenombrar()
  }
}
let pestPress: ReturnType<typeof createLongPress> | null = null
function onTabHeadDown(tab: Tab, i: number, e: PointerEvent) {
  if (e.button !== 0 || !pestanaRenombrable(props.ws, tab)) return
  if ((e.target as HTMLElement).closest('button, input')) return
  pestPress?.cancel()
  pestPress = createLongPress(() => {
    haptic(10)
    renombrarPestana(tab, i)
  })
  pestPress.down(e.clientX, e.clientY)
}
const onTabHeadMove = (e: PointerEvent) => pestPress?.move(e.clientX, e.clientY)
const onTabHeadEnd = () => pestPress?.cancel()
function onTabHeadContext(tab: Tab, i: number, e: MouseEvent) {
  if (!pestanaRenombrable(props.ws, tab)) return
  if ((e.target as HTMLElement).closest('button, input')) return
  e.preventDefault()
  pestPress?.cancel()
  renombrarPestana(tab, i)
}
function sumarPestana() {
  menu.value = false
  emit('sumar-pestana')
}
function closeWorkspace() {
  menu.value = false
  openClose({
    tipo: 'workspace',
    targetId: props.ws.id,
    label: wsName.value,
    tabCount: props.ws.tabs.length,
    origen: 'manual',
    destino: wsName.value,
    porQue: '',
  })
}
function closeTab(tab: Tab, i: number) {
  const name = tabLabel(tab.label, i)
  openClose({
    tipo: 'tab',
    targetId: tab.id,
    label: name,
    tabCount: 1,
    origen: 'manual',
    destino: `${wsName.value} / ${name}`,
    porQue: '',
  })
}
function outside(e: Event) {
  if (menuEl.value && !menuEl.value.contains(e.target as Node)) menu.value = false
}
function onEsc(e: Event) {
  if ((e as KeyboardEvent).key === 'Escape') menu.value = false
}

function onGripKey(e: KeyboardEvent) {
  if (!props.reorder) return
  if (e.key === 'ArrowUp') {
    e.preventDefault()
    emit('reorder-key', -1)
  } else if (e.key === 'ArrowDown') {
    e.preventDefault()
    emit('reorder-key', 1)
  }
}

function onMenuReorder(delta: -1 | 1) {
  if (!props.reorder) return
  if (delta === -1 && props.reorder.canUp === false) return
  if (delta === 1 && props.reorder.canDown === false) return
  emit('reorder-move', delta)
}
let gripX = 0
let gripY = 0
function onGripTouchStart(e: TouchEvent) {
  if (e.cancelable) e.preventDefault()
}
function onGripTouchMove(e: TouchEvent) {
  if (e.cancelable) e.preventDefault()
}
function onGripDown(e: PointerEvent) {
  if (e.button !== 0) return
  if (e.pointerType === 'touch') e.preventDefault()
  gripX = e.clientX
  gripY = e.clientY
  emit('grip-down', e)
}
function onGripMove(e: PointerEvent) {
  const armed = !!props.reorder?.arming || !!props.reorder?.lifting
  if (debeCancelarGripHoldPorMovimiento(gripX, gripY, e.clientX, e.clientY, armed)) emit('grip-cancel-hold')
}
function onGripEndCancel() {
  if (props.reorder?.arming || props.reorder?.lifting) return
  emit('grip-cancel-hold')
}
function togglePlegadaFromHead() {
  haptic(4)
  if (props.plegada) emit('toggle-plegada')
}
function onFoldClick() {
  haptic(4)
  emit('toggle-plegada')
}
watch(menu, (on) => {
  const f = on ? document.addEventListener : document.removeEventListener
  f.call(document, 'pointerdown', outside, true)
  f.call(document, 'keydown', onEsc)
})
const cardEl = ref<HTMLElement | null>(null)
let soltarVista = () => {}
onMounted(() => {
  if (cardEl.value) soltarVista = observarFueraDeVista(cardEl.value)
})
onBeforeUnmount(() => {
  soltarVista()
  cuerpoTween?.kill()
  cancelHold()
  pestPress?.cancel()
  clearTimeout(pestHold)
  detachPestDrag()
  document.removeEventListener('pointerdown', outside, true)
  document.removeEventListener('keydown', onEsc)
})

function onPestGripKey(tab: Tab, index: number, e: KeyboardEvent) {
  if (tab.agents.length < 2) return
  if (e.key === 'ArrowUp') {
    e.preventDefault()
    onPestanaReorderKey(tab, index, -1)
  } else if (e.key === 'ArrowDown') {
    e.preventDefault()
    onPestanaReorderKey(tab, index, 1)
  }
}
</script>

<template>
  <article
    ref="cardEl"
    class="ws"
    :data-estado="estado ?? 'calm'"
    :class="{
      'menu-open': menu,
      'is-plegada': plegada,
      'drop-before': reorder?.dropBefore,
      lifting: reorder?.lifting,
      arming: reorder?.arming,
    }"
    @pointerdown="pressStart"
    @pointerup="cancelHold"
    @pointermove="cancelHold"
    @pointercancel="cancelHold"
    @contextmenu="held && $event.preventDefault()"
  >
    <Transition name="salto">
      <span
        v-if="salto"
        class="ws-salto"
        :class="pulsoSalto('tarjetas', salto)"
        :style="{ '--salto-i': salto - 1 }"
        aria-hidden="true"
      >{{ salto }}</span>
    </Transition>
    <div class="body">
      <header class="ws-head">
        <button
          v-if="reorder"
          type="button"
          class="ws-grip hit"
          :aria-label="tr('tablero.card.moverTarjeta')"
          @keydown="onGripKey"
          @contextmenu.prevent
          @pointerdown.stop="onGripDown"
          @pointerup.stop="onGripEndCancel"
          @pointercancel.stop="onGripEndCancel"
          @pointermove.stop="onGripMove"
          @touchstart.stop.prevent="onGripTouchStart"
          @touchmove.stop.prevent="onGripTouchMove"
        />
        <button
          type="button"
          class="ws-fold hit"
          :class="{ 'fold-ico-on': plegada }"
          :aria-expanded="!plegada"
          :aria-label="plegada ? tr('tablero.card.desplegar') : tr('tablero.card.plegar')"
          @click="onFoldClick"
        >
          <Icon name="chevron" :size="16" class="fold-ico" />
        </button>
        <!-- Lugar fijo para la marca (el hexágono de la sesión única y el de respuesta nueva): todos los títulos
             arrancan en el mismo x, haya marca o no. -->
        <span class="ws-marca">
          <AvatarAnillo
            v-if="unica && anilloUnica"
            class="ws-anillo"
            :id="unica.pane_id"
            :estado="anilloUnica.estado"
            :urgente="anilloUnica.urgente"
            :size="12"
          />
        </span>
        <input
          v-if="editando?.tipo === 'grupo'"
          :ref="setInput"
          v-model="borrador"
          class="rename-input ws-rename"
          type="text"
          :maxlength="NOMBRE_MAX"
          :aria-label="tr('tablero.card.nombreGrupo')"
          enterkeyhint="done"
          @keydown="onRenombrarKey"
          @blur="cancelarRenombrar"
        />
        <button v-else type="button" class="ws-title-btn label" :aria-expanded="!plegada" @click="togglePlegadaFromHead">
          {{ wsView.label || tr('tablero.card.workspaceN', { n: wsView.number }) }}
        </button>
        <StatusPill v-if="pillWs" class="ws-pill" :status="pillWs.status" :label="pillWs.label" />
        <Transition name="tab-count-fade">
          <span v-if="plegada" key="count" class="tab-count">
            <span class="tab-count-full">{{ pestCountLabel }}</span>
            <span class="tab-count-short">{{ ws.tabs.length }}</span>
          </span>
        </Transition>
        <div v-if="!ws.pinned" ref="menuEl" class="ws-menu">
          <button
            type="button"
            class="dots"
            :aria-expanded="menu"
            aria-haspopup="menu"
            :aria-label="tr('tablero.card.masAcciones', { nombre: wsName })"
            @click="menu = !menu"
          >
            <Icon name="dots" :size="16" />
          </button>
          <Transition name="pop">
            <div v-if="menu" class="pop" role="menu" @pointerdown.stop>
              <template v-if="reorder">
                <button
                  type="button"
                  role="menuitem"
                  class="item"
                  :class="{ off: reorder.canUp === false }"
                  :aria-disabled="reorder.canUp === false ? 'true' : undefined"
                  @click="onMenuReorder(-1)"
                >
                  <Icon name="arrow-up" :size="13" /> {{ tr('tablero.card.subir') }}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  class="item"
                  :class="{ off: reorder.canDown === false }"
                  :aria-disabled="reorder.canDown === false ? 'true' : undefined"
                  @click="onMenuReorder(1)"
                >
                  <Icon name="down" :size="13" /> {{ tr('tablero.card.bajar') }}
                </button>
                <div class="pop-sep" role="separator" aria-hidden="true" />
              </template>
              <button v-if="puedeRenombrarGrupo" type="button" role="menuitem" class="item" @click="sumarPestana">
                <Icon name="plus" :size="13" /> {{ tr('tablero.card.sumarPestana') }}
              </button>
              <button v-if="puedeRenombrarGrupo" type="button" role="menuitem" class="item" @click="renombrarGrupo">
                <Icon name="pen" :size="13" /> {{ tr('tablero.card.renombrarGrupo') }}
              </button>
              <button v-if="puedeRenombrarGrupo && ws.tabs.length" type="button" role="menuitem" class="item" @click="renombrarPestanaActiva">
                <Icon name="pen" :size="13" /> {{ tr('tablero.card.renombrarPestana') }}
              </button>
              <button type="button" role="menuitem" class="item danger" @click="closeWorkspace"><Icon name="close" :size="13" /> {{ tr('tablero.card.cerrarWorkspace') }}</button>
            </div>
          </Transition>
        </div>
        <p v-if="plegadasErr" class="fold-err" role="alert">{{ plegadasErr }}</p>
        <p v-if="renombrarErr" class="fold-err" role="alert">{{ renombrarErr }}</p>
      </header>

      <Transition :css="false" @enter="onCuerpoEnter" @leave="onCuerpoLeave">
        <div v-show="!plegada" ref="wsBodyEl" class="ws-body" :aria-hidden="plegada">
      <section
        v-for="(tab, i) in wsView.tabs"
        :key="tab.id"
        :data-pest-tab="tab.id"
        class="tab"
        :class="{ here: tabHere(tab) }"
      >
        <TabLine :on="tabHere(tab)" />
        <div
          class="tab-head"
          :class="{ compact: ocultarTab(tab, i) && editando?.id !== tab.id }"
          @pointerdown="onTabHeadDown(tab, i, $event)"
          @pointermove="onTabHeadMove"
          @pointerup="onTabHeadEnd"
          @pointercancel="onTabHeadEnd"
          @contextmenu="onTabHeadContext(tab, i, $event)"
        >
          <input
            v-if="editando?.id === tab.id"
            :ref="setInput"
            v-model="borrador"
            class="rename-input tab-rename"
            type="text"
            :maxlength="NOMBRE_MAX"
            :aria-label="tr('tablero.card.nombrePestana')"
            enterkeyhint="done"
            @keydown="onRenombrarKey"
            @blur="cancelarRenombrar"
          />
          <span v-else-if="!ocultarTab(tab, i)" class="tab-name mono">{{ tabLabel(tab.label, i) }}</span>
          <button
            v-if="protectedTabClosable(ws, tab)"
            type="button"
            class="tab-close"
            :aria-label="tr('tablero.card.cerrarNombre', { nombre: tabLabel(tab.label, i) })"
            :title="tr('tablero.card.cerrarTab')"
            @click="closeTab(tab, i)"
          >
            <Icon name="close" :size="13" />
          </button>
        </div>
        <div
          v-for="(ag, ai) in tab.agents"
          :key="ag.pane_id"
          class="pestana-row"
          :class="{
            'drop-before': pestanaReorderUi(tab, ai).dropBefore,
            lifting: pestanaReorderUi(tab, ai).lifting,
          }"
        >
          <button
            v-if="tab.agents.length > 1 && !pestanaEsActiva(ag)"
            type="button"
            class="pest-grip hit"
            :aria-label="tr('tablero.card.moverPestana')"
            @keydown="onPestGripKey(tab, ai, $event)"
            @contextmenu.prevent
            @pointerdown.stop="onPestGripDown(tab, ai, $event)"
            @pointerup.stop="onPestGripCancelHold"
            @pointercancel.stop="onPestGripCancelHold"
            @pointermove.stop="onPestGripMove"
            @touchstart.stop.prevent="onPestTouchStart"
            @touchmove.stop.prevent="onPestTouchMove"
          />
          <Transition name="salto">
            <span
              v-if="numerosSesion[ag.pane_id]"
              class="sesion-salto"
              :class="pulsoSalto('sesiones', numerosSesion[ag.pane_id])"
              :style="{ '--salto-i': numerosSesion[ag.pane_id]! - 1 }"
              aria-hidden="true"
            >{{ numerosSesion[ag.pane_id] }}</span>
          </Transition>
          <AgentRow
            :agent="ag"
            :ws-label="wsView.label || tr('tablero.card.workspaceN', { n: wsView.number })"
            :now="now"
            :changed-from="transitions[ag.pane_id]"
            :hide-status="soloAgent"
            :tab-id="tab.id"
            :tab-label="tabLabel(tab.label, i)"
            :tab-label-raw="tab.label"
            :closable="!ws.pinned"
            :reina="tieneAbejas(ag, hijasDe?.get(ag.pane_id) ?? sinNodos)"
          />
          <AbejasLinea
            :reina="ag"
            :nodos="hijasDe?.get(ag.pane_id) ?? sinNodos"
            :clave="claveMadre(ag)"
            :vivas="vivas ?? sinVivas"
          />
        </div>
        <TerminalGroup v-if="tab.terminales?.length" :terminals="tab.terminales" :collapsible="tab.agents.length > 0" />
        <p v-else-if="!tab.agents.length" class="no-agent">{{ tr('tablero.card.sinAgente') }}</p>
      </section>
        </div>
      </Transition>
    </div>
  </article>
</template>

<style scoped>
.ws-grip {
  position: absolute;
  left: -10px;
  top: 50%;
  transform: translateY(-50%);
  z-index: 2;
  display: grid;
  place-items: center;
  width: 28px;
  height: 32px;
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  border-radius: var(--r-sm);
  color: var(--text-3);
  cursor: grab;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  opacity: 0;
  transition: opacity 0.2s, background 0.2s, color 0.2s;
}
.ws.is-plegada .ws-grip {
  opacity: 0.72;
}
.ws-fold {
  display: grid;
  place-items: center;
  flex: none;
  width: 32px;
  height: 32px;
  margin: 0;
  padding: 0;
  border: none;
  border-radius: var(--r-circulo);
  background: transparent;
  color: var(--text-3);
  cursor: pointer;
  transition: background 0.2s, color 0.2s, transform 0.25s var(--ease-out);
}
.ws-fold:focus-visible {
  color: var(--text-2);
  background: var(--surface-hover);
}
.fold-ico {
  transition: transform 0.28s var(--ease-out);
  transform: rotate(90deg);
}
.ws-fold.fold-ico-on .fold-ico {
  transform: rotate(0deg);
}
.tab-count-fade-enter-active,
.tab-count-fade-leave-active {
  transition: opacity 0.22s var(--ease-out);
}
.tab-count-fade-enter-from,
.tab-count-fade-leave-to {
  opacity: 0;
}
.ws-title-btn {
  flex: 1;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: none;
  background: none;
  text-align: left;
  cursor: pointer;
  font: inherit;
  color: inherit;
  white-space: nowrap;
}
.ws-title-btn.label {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tab-count {
  flex: none;
  font-size: var(--t-xs);
  color: var(--text-3);
  white-space: nowrap;
}
.tab-count-short {
  display: none;
}
.fold-err {
  flex: 1 1 100%;
  margin: 2px 0 0;
  font-size: var(--t-sm);
  color: var(--danger);
}
.ws.arming {
  transform: scale(0.992);
  opacity: 0.88;
}
@media (pointer: coarse) {
  .ws-grip,
  .pest-grip {
    display: none !important;
  }
}
.ws-grip::before {
  content: '';
  width: 10px;
  height: 16px;
  background: radial-gradient(circle at 50% 50%, currentColor 1.25px, transparent 1.4px);
  background-size: 10px 5px;
}
.ws:hover .ws-grip,
.ws.menu-open .ws-grip,
.ws.lifting .ws-grip,
.ws-grip:focus-visible {
  opacity: 1;
}
.ws-grip:hover,
.ws-grip:focus-visible {
  color: var(--text-2);
  background: var(--surface-hover);
}
@media (hover: none) {
  .ws-grip {
    opacity: 0.72;
  }
}
.ws.drop-before::after {
  content: '';
  position: absolute;
  left: 8px;
  right: 8px;
  top: -1px;
  height: 3px;
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--accent) 75%, transparent);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 35%, transparent);
  pointer-events: none;
  z-index: 3;
}
.ws.lifting:not(.drag-float) {
  opacity: 0.62;
  transform: scale(0.992);
  z-index: 2;
}
.ws.drag-float {
  position: relative;
  z-index: 6;
  opacity: 1;
  background: var(--surface);
  box-shadow: 0 18px 40px -16px rgb(0 0 0 / 0.55), 0 0 0 1px var(--line);
  will-change: transform;
}
.ws-menu {
  position: relative;
  margin-left: auto;
}
.dots {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border-radius: var(--r-circulo);
  color: var(--text-3);
  opacity: 0;
  transition: opacity 0.2s, background 0.2s, color 0.2s;
}
.ws:hover .dots,
.ws.menu-open .dots,
.dots:focus-visible {
  opacity: 1;
}
@media (hover: none) {
  .dots { opacity: 0.55; }
}
@media (hover: hover) {
  .ws-menu { transition: margin 0.25s var(--ease-out); }
  .dots { transition: opacity 0.2s, background 0.2s, color 0.2s, width 0.25s var(--ease-out); }
  .ws:not(:hover):not(.menu-open):not(:focus-within) .ws-menu { margin-left: -10px; }
  .ws:not(:hover):not(.menu-open):not(:focus-within) .dots { width: 0; }
}
.tab-close {
  display: grid;
  place-items: center;
  flex: none;
  width: 28px;
  height: 28px;
  margin-left: auto;
  border-radius: var(--r-circulo);
  color: var(--text-3);
  opacity: 0;
  transition: opacity 0.2s, background 0.2s, color 0.2s;
}
.tab:hover .tab-close,
.tab-close:focus-visible {
  opacity: 1;
}
@media (hover: none) {
  .tab-close { opacity: 0.55; width: 36px; height: 36px; margin-right: -4px; }
}
.tab-close:hover {
  color: var(--danger);
  background: var(--danger-soft);
}
.pop {
  position: absolute;
  right: 0;
  top: calc(100% + 4px);
  z-index: 8;
  min-width: 190px;
  padding: 4px;
  border-radius: var(--r-12);
  background: var(--surface);
  border: 1px solid var(--line-2);
  box-shadow: var(--shadow-pop);
  transform-origin: 100% 0;
}
.item {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 36px;
  padding: 0 10px;
  border-radius: var(--r-sm);
  font-size: var(--t-md);
  text-align: left;
  color: var(--text);
}
.item.off,
.item[aria-disabled='true'] {
  opacity: 0.42;
  cursor: default;
  pointer-events: none;
}
.item.danger { color: var(--danger); }
.pop-sep {
  height: 1px;
  margin: 4px 8px;
  background: var(--line);
}
@media (hover: hover) {
  .ws-fold:hover {
    color: var(--text-2);
    background: var(--surface-hover);
  }
  .dots:hover {
    color: var(--text);
    background: var(--surface-hover);
  }
  .item:not(.danger):not(.off):hover {
    background: var(--surface-hover);
  }
  .item.danger:hover {
    background: var(--danger-soft);
  }
}
.pop-enter-active { transition: opacity 0.18s, transform 0.35s var(--spring); }
.pop-leave-active { transition: opacity 0.12s; }
.pop-enter-from { opacity: 0; transform: scale(0.92) translateY(-4px); }
.pop-leave-to { opacity: 0; }

/* Números de salto (Alt / Alt+Shift): miel de la casa. Las tarjetas, celdas del panal; las sesiones, teclas. */
.ws-salto,
.sesion-salto {
  position: absolute;
  z-index: 2;
  display: grid;
  place-items: center;
  height: 22px;
  font-family: var(--font-display);
  font-size: var(--t-sm);
  font-weight: 700;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}
.ws-salto::before,
.ws-salto::after,
.sesion-salto::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  background: var(--miel);
  opacity: 0;
}
/* Sobre el chevrón de plegar (como una KeyTip, a la izquierda del nombre): no tapa el estado ni lo corta la lista. */
.ws-salto {
  top: 19px;
  left: 30px;
  width: 25px;
  color: var(--accent-ink);
}
/* La celda va en ::before (y la onda en ::after) para que el recorte no corte la onda. */
.ws-salto::before,
.ws-salto::after {
  clip-path: polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%);
}
.ws-salto::before {
  opacity: 1;
}
.sesion-salto {
  top: 50%;
  right: 6px;
  min-width: 22px;
  padding: 0 6px;
  translate: 0 -50%;
  border-radius: var(--r-sm);
  border: 1px solid color-mix(in srgb, var(--miel) 45%, transparent);
  background: color-mix(in srgb, var(--miel) 14%, var(--surface-2));
  color: var(--miel);
}
/* Entran en escalera desde la fila (18 ms entre uno y otro) y salen juntos y rápido al soltar Alt. */
.salto-enter-active {
  transition:
    transform 0.24s var(--spring-soft) calc(var(--salto-i, 0) * 18ms),
    opacity 0.14s var(--ease-out) calc(var(--salto-i, 0) * 18ms);
}
.salto-leave-active {
  transition:
    transform 0.1s ease-in,
    opacity 0.1s ease-in;
}
.salto-enter-from {
  opacity: 0;
  transform: translateX(-6px) scale(0.6);
}
.salto-leave-to {
  opacity: 0;
  transform: scale(0.8);
}
/* El número elegido: late una vez y suelta una onda de miel (la misma duración que la puerta de la Reunión). */
.pulso-a { animation: salto-late-a 0.32s var(--ease-out); }
.pulso-b { animation: salto-late-b 0.32s var(--ease-out); }
.pulso-a::after { animation: salto-onda-a 0.32s var(--ease-out); }
.pulso-b::after { animation: salto-onda-b 0.32s var(--ease-out); }
@keyframes salto-late-a {
  40% { transform: scale(1.22); }
}
@keyframes salto-late-b {
  40% { transform: scale(1.22); }
}
@keyframes salto-onda-a {
  from { opacity: 0.55; transform: scale(1); }
  to { opacity: 0; transform: scale(1.9); }
}
@keyframes salto-onda-b {
  from { opacity: 0.55; transform: scale(1); }
  to { opacity: 0; transform: scale(1.9); }
}
@media (prefers-reduced-motion: reduce) {
  .salto-enter-active,
  .salto-leave-active {
    transition: opacity 0.1s linear;
  }
  .salto-enter-from,
  .salto-leave-to {
    transform: none;
  }
  .pulso-a,
  .pulso-b,
  .pulso-a::after,
  .pulso-b::after {
    animation: none;
  }
}
:root[data-motion='soft'] .salto-enter-active,
:root[data-motion='soft'] .salto-leave-active {
  transition: opacity 0.1s linear;
}
:root[data-motion='soft'] .salto-enter-from,
:root[data-motion='soft'] .salto-leave-to {
  transform: none;
}
:root[data-motion='soft'] .pulso-a,
:root[data-motion='soft'] .pulso-b,
:root[data-motion='soft'] .pulso-a::after,
:root[data-motion='soft'] .pulso-b::after {
  animation: none;
}
.ws {
  position: relative;
  min-width: 0;
  max-width: 100%;
  padding: 16px 12px 16px 16px;
  border-radius: var(--r-lg);
  transition: background-color 0.2s var(--ease-out), box-shadow 0.35s var(--ease-out);
}
@media (hover: hover) and (pointer: fine) {
  .ws:hover:not(.flying):not(.drag-float) {
    background: color-mix(in srgb, var(--surface) 60%, transparent);
  }
}
.ws.is-plegada {
  box-shadow: inset 0 -1px 0 var(--line);
}
.ws.is-plegada .ws-head {
  padding-bottom: 0;
}
.ws.flying {
  z-index: 3;
  background: var(--surface);
  box-shadow: 0 18px 40px -16px rgb(0 0 0 / 0.55), 0 0 0 1px var(--line);
}
.body {
  position: relative;
}

.ws::after {
  content: '';
  position: absolute;
  left: 16px;
  right: 14px;
  bottom: 0;
  height: 1px;
  background: var(--line);
}

.body {
  min-width: 0;
}
.ws-marca {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 12px;
  margin-right: -2px;
}
.ws-head {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 32px;
  padding: 0 4px 6px 12px;
}
.pestana-row {
  position: relative;
}
.pestana-row.drop-before::before {
  content: '';
  position: absolute;
  left: 8px;
  right: 8px;
  top: -1px;
  height: 3px;
  border-radius: var(--r-pill);
  background: color-mix(in srgb, var(--accent) 75%, transparent);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--accent) 35%, transparent);
  pointer-events: none;
  z-index: 3;
}
.pestana-row.lifting {
  opacity: 0.62;
}
.pest-grip {
  position: absolute;
  left: -6px;
  top: 14px;
  z-index: 2;
  display: grid;
  place-items: center;
  width: 24px;
  height: 28px;
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  border-radius: var(--r-xs);
  color: var(--text-3);
  cursor: grab;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
  opacity: 0;
  transition: opacity 0.2s, background 0.2s, color 0.2s;
}
.pest-grip::before {
  content: '';
  width: 8px;
  height: 14px;
  background: radial-gradient(circle at 50% 50%, currentColor 1px, transparent 1.2px);
  background-size: 8px 4px;
}
.tab:hover .pest-grip,
.pestana-row.lifting .pest-grip,
.pest-grip:focus-visible {
  opacity: 1;
}
.pest-grip:hover,
.pest-grip:focus-visible {
  color: var(--text-2);
  background: var(--surface-hover);
}
@media (hover: none) {
  .pest-grip {
    opacity: 0.72;
    width: 40px;
    height: 40px;
    left: -8px;
    top: 8px;
  }
}
:root.orq-arrastrando-pestana .scroll,
:root.orq-arrastrando-pestana .body {
  touch-action: none;
}
.label {
  min-width: 0;
  font-family: var(--font-display);
  font-weight: 600;
  font-size: 18px;
  line-height: 1.2;
  letter-spacing: -0.02em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tab {
  position: relative;
  margin-top: 4px;
  border-radius: var(--r-md);
  transition: background 0.4s var(--ease-out), box-shadow 0.4s var(--ease-out);
}
.tab::before {
  content: '';
  position: absolute;
  left: 0;
  top: 10px;
  bottom: 10px;
  width: 2px;
  border-radius: var(--r-2);
  background: var(--line-2);
  transition: background 0.4s, top 0.4s var(--ease-out), bottom 0.4s var(--ease-out), box-shadow 0.4s;
}
.tab-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 6px 0 12px;
  min-height: 30px;
}
.tab-head.compact {
  min-height: 0;
  padding-top: 2px;
  justify-content: flex-end;
}
.rename-input {
  flex: 1;
  min-width: 0;
  min-height: 44px;
  box-sizing: border-box;
  margin: 0;
  padding: 0 10px;
  font: inherit;
  font-size: 16px;
  color: var(--text);
  background: var(--surface-hover);
  border: 1px solid var(--line-2);
  border-radius: var(--r-sm);
  outline: none;
}
.rename-input:focus-visible {
  border-color: var(--accent-line);
}
.tab-name {
  -webkit-touch-callout: none;
  user-select: none;
  -webkit-user-select: none;
  font-size: var(--t-xs);
  letter-spacing: 0.01em;
  color: var(--text-3);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.no-agent {
  margin: 2px 0 8px;
  padding: 0 12px;
  font-size: var(--t-md);
  color: var(--text-4);
  font-style: italic;
}

@media (max-width: 640px) {
  .tab-count-full {
    display: none;
  }
  .tab-count-short {
    display: inline;
    min-width: 1.25rem;
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
  /* En el celu el estado del grupo queda como un punto: el título necesita el ancho. */
  .ws-pill {
    flex: none;
    width: 22px;
    padding: 0;
    gap: 0;
    justify-content: center;
  }
  .ws-pill :deep(.text) {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
}
</style>
