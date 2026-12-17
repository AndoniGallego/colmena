<script setup lang="ts">
import AvatarAnillo from './AvatarAnillo.vue'
import { estadoAnilloDe } from '../lib/anilloVivo'
import { computed, nextTick, onBeforeUnmount, onMounted, provide, ref, watch } from 'vue'
import { PLAN_ULTIMOS, vigentesDePlan, versionesDePlan } from '../lib/plan'
import { plainPreview } from '../lib/preview'
import { estadoDeFila, type EstadoVisual } from '../lib/estadoVisual'
import { abejasDeReina, pillConAbejas } from '../lib/abejas'
import { arbolTablero } from '../state/saltos'
import { groupThread, type IndexedItem } from '../lib/transcript'
import { t } from '../i18n'
import { abrirEnPc } from '../state/app'
import { irAPcAviso, irAPcEnviando, irAPcSesion } from '../state/irAPc'
import { debeAutofocoAlAbrir, estaEditando } from '../lib/autofocoChat'
import { composerRequest, dlg } from '../state/dialogo'
import { activeId, atenderSesion, cerrarSesionPorGesto, chat, closeSessionChat, coldLink, currentSession, discardPending, loadOlder, openSessionId, retryLoad, retryPending, sendFromSession, settledIdx, threadItems } from '../state/session'
import { resizeAction } from '../lib/pegado'
import { gsap, isSoft, useGsap } from '../motion'
import { useVolverSwipe } from '../lib/useVolverSwipe'
import Icon from './Icon.vue'
import ViewHeader from './ViewHeader.vue'
import LogoLoader from './LogoLoader.vue'
import SessionComposer from './SessionComposer.vue'
import PlanBarra from './PlanBarra.vue'
import PreguntasDock from './PreguntasDock.vue'
import { dockHold, pendientes } from '../lib/stepper'
import type { LoteDock } from '../lib/dock'
import CompactDivider from './CompactDivider.vue'
import DialogCard from './DialogCard.vue'
import PedidosPestanaChat from './PedidosPestanaChat.vue'
import PinSheet from './PinSheet.vue'
import SessionMessage from './SessionMessage.vue'
import SeguirDesde from './SeguirDesde.vue'
import SubagentesStrip from './SubagentesStrip.vue'
import { nudgeSubagentes, stopSubagentes, subagentes, watchSubagentes } from '../state/subagentes'
import StatusLine from './StatusLine.vue'
import StatusPill from './StatusPill.vue'
import ToolGroup from './ToolGroup.vue'
import TrabajandoIndicador from './TrabajandoIndicador.vue'
import ChatFotos from './ChatFotos.vue'
import CambiosView from './CambiosView.vue'
import { cambios, cargarCambios, limpiarCambios } from '../state/cambios'
import { esSesionTerminal, esTerminalPropia } from '../lib/terminalPropia'
import { abrirVivo, loadTerminalConfig, vivoHabilitado } from '../state/terminalVivo'
import { tconfig } from '../state/terminalActions'
import { recortarRuta } from '../lib/recortarRuta'
import { pillConRetomando } from '../lib/retomando'
import { retomadoEn, retomando } from '../state/retomando'

const props = defineProps<{ desktop: boolean }>()
const seguirDesde = ref<InstanceType<typeof SeguirDesde> | null>(null)

const NOSWIPE = '.md-table, .md-code, textarea, input, [data-noswipe]'
const QUIET_TAIL = 8
const NEAR = 80

const root = ref<HTMLElement | null>(null)
const scroller = ref<HTMLElement | null>(null)
const content = ref<HTMLElement | null>(null)
const sentinel = ref<HTMLElement | null>(null)
const stick = ref(true)
const showJump = ref(false)
const baseline = ref(-1)

const cur = computed(() => currentSession())
const agent = computed(() => cur.value?.agent ?? null)
const status = computed(() => agent.value?.status ?? chat.head.status)
const anillo = computed(() => (agent.value ? estadoAnilloDe(agent.value) : null))
const title = computed(() => plainPreview(agent.value?.title ?? chat.head.title) || plainPreview(agent.value?.doing ?? '') || t('chat.sesion'))
/** A bare number ("1") says nothing on its own: it reads as "Pestaña 1". */
const tabName = computed(() => {
  const l = cur.value?.tab.label?.trim() ?? ''
  return /^(tab\s*)?\d+$/i.test(l) ? t('chat.pestana', { n: l.replace(/\D/g, '') }) : l
})
const where = computed(() => (cur.value ? [cur.value.ws.label, tabName.value].filter(Boolean).join(' › ') : ''))
const paneId = computed(() => agent.value?.pane_id || chat.head.paneId || '')
const showIrAPc = computed(() => esSesionTerminal(paneId.value) && !!openSessionId.value)
const avisoIrAPc = computed(() => (irAPcAviso.value && irAPcAviso.value.sid === openSessionId.value ? irAPcAviso.value : null))
const showVivo = computed(() => esTerminalPropia(paneId.value) && vivoHabilitado.value)
const blocked = computed(() => status.value === 'blocked')
const answerable = computed(() => dlg.view?.tipo === 'permiso' || dlg.view?.tipo === 'pregunta')
const working = computed(() => status.value === 'working')
/** Lo mismo que rechazaría el servidor al correr un bloque comando, dicho antes de tocar. */
const comandoOcupada = computed(() =>
  working.value ? t('tarjetas.comando.trabajando') : blocked.value ? t('tarjetas.comando.esperaAprobacion') : '',
)
// Uno de los cuatro estados: con abejas trabajando la sesión sigue «Trabajando».
const estadoSesion = computed<EstadoVisual>(() =>
  estadoDeFila(agent.value ?? { status: status.value, asks_user: false, subagentes_trabajando: subagentes.value.filter((s) => s.estado === 'trabajando').length }),
)
const pill = computed(() => pillConAbejas(pillConRetomando({ status: estadoSesion.value }, retomando(openSessionId.value)), abejasConteo.value))
/** Las demás abejas de esta reina (sesiones que lanzó y trabajadores de fondo), planas en la tira de arriba del input. */
const abejasExtra = computed(() => {
  const a = agent.value
  if (!a) return []
  // Los subagentes de esta sesión ya llegan por `items`; los de sus abejas sí van.
  return abejasDeReina(a, arbolTablero.value.hijasDe.get(a.pane_id) ?? []).filter((x) => x.id !== `s:${a.pane_id}`)
})
/** Las abejas contadas igual que en el tablero: una sola función (`abejasDeReina`) para la barra del chat y la línea de la reina. */
const abejasConteo = computed(() => {
  const a = agent.value
  return a ? abejasDeReina(a, arbolTablero.value.hijasDe.get(a.pane_id) ?? []) : undefined
})
const label = computed(() => `${title.value.slice(0, 150)} (${paneId.value})`)

const waiting = computed(() => !chat.loaded && !chat.error && !chat.missing)
const entries = computed(() => groupThread(threadItems.value))
const lastKey = computed(() => entries.value[entries.value.length - 1]?.key)

const quiet = (item: IndexedItem) => item.idx <= baseline.value || settledIdx.has(item.idx)

const pendingItems = computed(() =>
  chat.pending.map((p) => {
    const paths = p.files.map((f) => `/uploads/${f.id}`)
    const text = p.text
      ? `${p.text}${paths.map((x) => ` (Adjunto: ${x})`).join('')}`
      : paths.length
        ? `Te paso ${paths.join(', ')}`
        : ''
    return { p, item: { kind: 'user', text, name: '', summary: '', ts: '', idx: -1 } as IndexedItem }
  }),
)

/** Cuándo mandó Ando el último mensaje que aún no vuelve del servidor (los encolados a mitad de turno no empiezan uno). */
const enviadoTs = computed(() => chat.pending.filter((p) => !p.queued && p.phase !== 'failed').reduce((ts, p) => (p.ts > ts ? p.ts : ts), ''))

// Reply that followed each claude message, so an option card knows it was answered.
const answers = computed(() => {
  const out = new Map<number, string>()
  let next: string | null = chat.pending.length ? chat.pending[chat.pending.length - 1].text || '(archivo)' : null
  for (let i = threadItems.value.length - 1; i >= 0; i--) {
    const it = threadItems.value[i]
    if (it.kind === 'user') next = it.text
    else if (it.kind === 'claude' && next !== null) out.set(it.idx, next)
  }
  return out
})
// Plan escrito por Claude: la barra muestra el vigente y las tarjetas viejas del mismo id se pliegan.
const mensajesPlan = computed(() => threadItems.value.filter((it) => it.kind === 'claude').map((it) => ({ assistant: true, text: it.text })))
const vigentes = computed(() => vigentesDePlan(mensajesPlan.value))
provide(PLAN_ULTIMOS, computed(() => versionesDePlan(mensajesPlan.value)))
const pickOption = (text: string) => sendFromSession(paneId.value, label.value, text, [])
const preguntas = ref<InstanceType<typeof PreguntasDock> | null>(null)
const focusComposer = () => {
  if (preguntas.value?.release()) return
  root.value?.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus()
}
// Questions of the last message, while nothing was sent after it.
const pend = computed(() => {
  if (!chat.loaded) return null
  const items = threadItems.value
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i]
    if (it.kind !== 'claude' && it.kind !== 'user') continue
    return pendientes([{ id: String(it.idx), assistant: it.kind === 'claude', text: it.text }], chat.pending.length > 0)
  }
  return null
})
const lotes = computed<LoteDock[]>(() => (pend.value ? [{ key: `s:${openSessionId.value || paneId.value}`, sig: pend.value.sig, questions: pend.value.questions }] : []))
watch(composerRequest, () => nextTick(focusComposer))
const punteroFino = window.matchMedia('(hover: hover) and (pointer: fine)')
const autofoco = () => {
  if (!debeAutofocoAlAbrir({ desktop: props.desktop, punteroFino: punteroFino.matches, editando: estaEditando(document.activeElement) })) return
  root.value?.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus({ preventScroll: true })
}
watch(openSessionId, () => nextTick(autofoco))

const verCambios = ref(false)
/** On the phone the workspace line and the status line fold under the title, closed by default. */
const metaOpen = ref(false)
const cambiosN = computed(() => (cambios.sid === openSessionId.value && cambios.data?.repo ? cambios.data.archivos_total : null))
watch(
  openSessionId,
  (id) => {
    verCambios.value = false
    if (id) cargarCambios(id)
    else limpiarCambios()
  },
  { immediate: true },
)


const nearBottom = () => {
  const el = scroller.value
  return !el || el.scrollHeight - el.scrollTop - el.clientHeight < NEAR
}

let lastTop = 0
function onScroll() {
  const el = scroller.value
  if (!el) return
  if (nearBottom()) {
    stick.value = true
    showJump.value = false
  } else if (el.scrollTop < lastTop - 2) {
    stick.value = false
  }
  lastTop = el.scrollTop
}

function toBottom(smooth = false) {
  const el = scroller.value
  if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior: smooth && !isSoft() ? 'smooth' : 'auto' })
  stick.value = true
  showJump.value = false
}

let ro: ResizeObserver | null = null
let io: IntersectionObserver | null = null

function watchSentinel() {
  if (!io || !sentinel.value) return
  io.unobserve(sentinel.value)
  io.observe(sentinel.value)
}

function onEsc(e: KeyboardEvent) {
  if (e.key !== 'Escape' || e.defaultPrevented || !props.desktop || !openSessionId.value) return
  if (document.querySelector('[aria-modal="true"]')) return
  const el = e.target as HTMLElement | null
  if (el?.closest?.('textarea, input, select, [contenteditable="true"]')) return
  e.preventDefault()
  closeSessionChat()
}

const abriendoEnPc = ref(false)
const avisoPc = ref<string | null>(null)
let avisoPcTimer: ReturnType<typeof setTimeout> | undefined

function mostrarAvisoPc(texto: string) {
  avisoPc.value = texto
  clearTimeout(avisoPcTimer)
  avisoPcTimer = setTimeout(() => (avisoPc.value = null), 3000)
}

function abrirTerminalConPin() {
  abrirVivo(paneId.value, title.value, { pedirPin: true })
}

async function pedirAbrirEnPc() {
  if (abriendoEnPc.value || !paneId.value) return
  abriendoEnPc.value = true
  try {
    const r = await abrirEnPc(paneId.value, title.value)
    mostrarAvisoPc(r.ok ? t('chat.avisoAbierto') : t('chat.avisoSinColmena'))
  } catch {
    mostrarAvisoPc(t('chat.avisoNoPude'))
  } finally {
    abriendoEnPc.value = false
  }
}

onMounted(() => {
  if (!tconfig.value) void loadTerminalConfig()
  void nextTick(autofoco)
  window.addEventListener('keydown', onEsc)
  ro = new ResizeObserver((es) => {
    const act = resizeAction(stick.value, es.map((e) => e.target), content.value)
    if (act === 'bottom') toBottom()
    else if (act === 'jump' && chat.loaded) showJump.value = true
  })
  if (content.value) ro.observe(content.value)
  if (scroller.value) ro.observe(scroller.value)
  io = new IntersectionObserver(
    (es) => {
      if (es.some((e) => e.isIntersecting) && chat.loaded && chat.before !== null) void loadOlder()
    },
    { root: scroller.value, rootMargin: '240px 0px 0px 0px' },
  )
  watchSentinel()
  enter()
})
onBeforeUnmount(() => {
  clearTimeout(avisoPcTimer)
  window.removeEventListener('keydown', onEsc)
  stopSubagentes()
  ro?.disconnect()
  io?.disconnect()
})

watch(
  threadItems,
  async (next, prev) => {
    const el = scroller.value
    if (!el) return
    const prepended = !!prev.length && !!next.length && next[0].idx < prev[0].idx
    const h = el.scrollHeight
    const top = el.scrollTop
    await nextTick()
    if (prepended) {
      el.scrollTop = top + (el.scrollHeight - h)
      lastTop = el.scrollTop
      watchSentinel()
    }
  },
  { flush: 'pre' },
)

watch(
  () => chat.loaded,
  async (on) => {
    if (!on) return
    const last = threadItems.value[threadItems.value.length - 1]
    baseline.value = (last?.idx ?? -1) - QUIET_TAIL
    await nextTick()
    toBottom()
    watchSentinel()
  },
  { immediate: true },
)

watch(
  openSessionId,
  (id) => (id ? watchSubagentes(id, () => working.value) : stopSubagentes()),
  { immediate: true },
)
watch(working, (on) => on && nudgeSubagentes())

watch(activeId, () => {
  baseline.value = -1
  stick.value = true
  showJump.value = false
})

watch(
  () => chat.pending.length,
  (n, o) => n > o && nextTick(() => toBottom(true)),
)

// ---------- entrance, and swipe back on touch ----------
const { run } = useGsap()

function enter() {
  const el = root.value
  if (!el || isSoft() || coldLink.value) return
  const q = gsap.utils.selector(el)
  run(() => {
    // Valores finales explícitos: si se leen de la hoja de estilos en medio de una transición, quedan transparentes.
    const cabeza = q('.head > *')
    const dock = q('.dock')
    if (cabeza.length) gsap.fromTo(cabeza, { y: -10, opacity: 0 }, { y: 0, opacity: 1, duration: 0.5, ease: 'power3.out', stagger: 0.05, delay: 0.1, clearProps: 'opacity,transform' })
    if (dock.length) gsap.fromTo(dock, { y: 26, opacity: 0 }, { y: 0, opacity: 1, duration: 0.6, ease: 'power3.out', delay: 0.15, clearProps: 'opacity,transform' })
  })
}

function onAtender() {
  atenderSesion()
}

useVolverSwipe(root, { desktop: () => props.desktop, onVolver: cerrarSesionPorGesto, noSwipe: NOSWIPE })

</script>

<template>
  <section
    ref="root"
    class="sess"
    :class="{ desktop }"
    :aria-label="t('chat.aria')"
    @pointerdown="onAtender"
    @keydown="onAtender"
    @wheel.passive="onAtender"
    @touchstart.passive="onAtender"
  >
    <nav v-if="desktop" class="crumb" :aria-label="t('chat.dondeEstas')">
      <button type="button" class="crumb-back hit" :title="t('chat.volverEsc')" @click="closeSessionChat">
        <Icon name="back" :size="14" /><span>{{ t('chat.volver') }}</span>
      </button>
      <ol v-if="cur" class="crumb-path">
        <li v-if="cur.ws.label" class="crumb-ws">{{ cur.ws.label }}</li>
        <li v-if="tabName" class="crumb-here">{{ tabName }}</li>
      </ol>
    </nav>
    <ViewHeader compact class="head" :sticky="true">
      <template #back>
        <button
          v-if="!desktop"
          type="button"
          class="btn btn-back back"
          :aria-label="t('chat.volver')"
          @click="closeSessionChat"
        >
          <Icon name="back" :size="19" />
        </button>
      </template>
      <template #title>
        <div v-if="desktop" class="who">
          <AvatarAnillo v-if="agent && anillo" :id="agent.pane_id" :estado="anillo.estado" :urgente="anillo.urgente" :size="20" />
          <h1 :title="title">{{ title }}</h1>
        </div>
        <button
          v-else
          type="button"
          class="who who-btn"
          data-meta-toggle
          :aria-expanded="metaOpen"
          :aria-label="metaOpen ? t('chat.ocultarDetalles') : t('chat.verDetalles')"
          @click="metaOpen = !metaOpen"
        >
          <AvatarAnillo v-if="agent && anillo" :id="agent.pane_id" :estado="anillo.estado" :urgente="anillo.urgente" :size="20" />
          <h1 :title="title">{{ title }}</h1>
          <Icon class="who-chev" name="chevron" :size="13" />
        </button>
      </template>
      <template #actions>
        <StatusPill v-if="estadoSesion !== 'unknown'" :status="pill.status" :label="pill.label" class="head-pill largo" small />
        <StatusPill v-if="estadoSesion !== 'unknown'" :status="pill.status" :title="pill.label" :aria-label="pill.label" role="img" class="head-pill corto" small />
        <button
          v-if="openSessionId"
          type="button"
          class="term-act"
          :class="{ on: verCambios }"
          :aria-label="t('chat.verCambios')"
          :aria-pressed="verCambios"
          @click="verCambios = !verCambios"
        >
          <Icon name="branch" :size="14" /><span>{{ t('chat.cambios') }}</span><span v-if="cambiosN" class="cnt mono">{{ cambiosN }}</span>
        </button>
        <button
          v-if="showVivo"
          type="button"
          class="term-act vivo"
          :aria-label="t('chat.abrirTerminalVivo')"
          @click="abrirTerminalConPin"
        >
          <Icon name="terminal" :size="14" /><span>{{ t('chat.abrirTerminal') }}</span>
        </button>
        <button
          v-if="showVivo && !desktop"
          type="button"
          class="term-act pc"
          :aria-label="t('chat.abrirEnPc')"
          :disabled="abriendoEnPc"
          :aria-busy="abriendoEnPc"
          @click="pedirAbrirEnPc"
        >
          <Icon name="monitor" :size="14" /><span>{{ t('chat.abrirEnPc') }}</span>
        </button>
        <button
          v-if="showIrAPc"
          type="button"
          class="term-act pc"
          :aria-label="t('chat.irAPc')"
          :title="t('chat.irAPcTitulo')"
          :disabled="!!irAPcEnviando[openSessionId!]"
          :aria-busy="!!irAPcEnviando[openSessionId!]"
          @click="irAPcSesion(openSessionId!)"
        >
          <Icon name="terminal" :size="14" /><span>{{ t('chat.irAPc') }}</span>
        </button>
      </template>
    </ViewHeader>
    <p v-if="avisoIrAPc" class="pc-aviso mono" :class="{ err: !avisoIrAPc.ok }" role="status">{{ avisoIrAPc.texto }}</p>
    <p v-if="avisoPc" class="pc-aviso mono" role="status">{{ avisoPc }}</p>
    <div v-if="!desktop && metaOpen && where" class="where-row" :title="where">{{ recortarRuta(where, 60) }}</div>
    <StatusLine v-if="chat.loaded && (desktop || metaOpen)" class="statline" :line="chat.statusLine" :ctx="agent?.ctx ?? null" />

    <PlanBarra v-if="vigentes.length && !verCambios" class="plan-barra" :vigentes="vigentes" />

    <CambiosView v-if="verCambios && openSessionId" :sid="openSessionId" :desktop="desktop" :status="status" />

    <div v-show="!verCambios" ref="scroller" class="scroll" @scroll.passive="onScroll">
      <div ref="content" class="thread">
        <div ref="sentinel" class="sentinel" aria-hidden="true">
          <span v-if="chat.loadingOlder" class="older mono"><i class="spin" /> {{ t('chat.cargandoAnteriores') }}</span>
        </div>

        <div v-if="chat.missing" class="state">
          <p class="kicker">{{ t('chat.sinRastro') }}</p>
          <h2>{{ t('chat.sinRastroTitulo') }}</h2>
          <p class="sub">{{ desktop ? t('chat.sinRastroEscritorio') : t('chat.sinRastroCelu') }}</p>
          <button class="btn" @click="closeSessionChat"><Icon name="back" :size="14" /> {{ t('chat.volver') }}</button>
        </div>

        <div v-else-if="chat.error" class="state">
          <p class="kicker err">{{ t('chat.noPudeLeerla') }}</p>
          <h2>{{ chat.error }}</h2>
          <button class="btn hit" @click="retryLoad"><Icon name="refresh" :size="14" /> {{ t('chat.reintentar') }}</button>
        </div>

        <template v-else-if="chat.loaded">
          <p v-if="!entries.length" class="blank mono">{{ t('chat.vacio') }}</p>
          <template v-for="e in entries" :key="e.key">
            <ToolGroup v-if="e.type === 'tools'" :tools="e.tools" :live="working && e.key === lastKey" :quiet="quiet(e.tools[e.tools.length - 1])" />
            <ChatFotos v-else-if="e.item.kind === 'imagenes' && e.item.fotos?.length" :fotos="e.item.fotos" :quiet="quiet(e.item)" />
            <CompactDivider v-else-if="e.item.kind === 'compact'" :item="e.item" :quiet="quiet(e.item)" />
            <SessionMessage
              v-else
              :item="e.item"
              :quiet="quiet(e.item)"
              :answer="answers.get(e.item.idx)"
              :session-id="openSessionId ?? undefined"
              :locked="blocked"
              :comando-ocupada="comandoOcupada"
              :abriendo-copia="seguirDesde?.abriendo"
              @pick="pickOption"
              @other="focusComposer"
              @seguir="(uuid, boton) => seguirDesde?.pedir(uuid, boton)"
            />
          </template>
          <div v-for="{ p, item } in pendingItems" :key="p.key" class="pend" :class="p.phase">
            <SessionMessage :item="item" />
            <p v-if="p.phase === 'failed'" class="pend-err" role="alert">
              <Icon name="warn" :size="12" /> <span>{{ p.error || t('chat.noSeEnvio') }}</span>
              <button class="hit" @click="retryPending(p)">{{ t('chat.reintentar') }}</button>
              <button class="hit" @click="discardPending(p)">{{ t('chat.descartar') }}</button>
            </p>
            <p v-else-if="p.queued" class="pend-queue" role="status">{{ t('chat.enCola') }}</p>
          </div>
          <DialogCard v-if="openSessionId" :session-id="openSessionId" :status="status" :tab-id="cur?.tab.id" :vivo="showVivo" @vivo="abrirTerminalConPin" />
          <PedidosPestanaChat v-if="openSessionId" :session-id="openSessionId" />
          <TrabajandoIndicador :working="working" :items="threadItems" :session-id="openSessionId" :turno-ts="chat.turnoTs" :enviado-ts="enviadoTs" :cargado="chat.loaded" :estado="status" :retomado-ms="openSessionId ? retomadoEn[openSessionId] ?? null : null" />
        </template>
      </div>
    </div>

    <Transition name="load">
      <LogoLoader v-if="waiting" class="loading" />
    </Transition>

    <PinSheet />

    <div v-show="!verCambios" class="dock">
      <Transition name="jump">
        <button v-if="showJump" class="jump hit" :aria-label="t('chat.irAlFinal')" @click="toBottom(true)"><Icon name="down" :size="14" /> {{ t('chat.irAlFinal') }}</button>
      </Transition>
      <Transition name="rise">
        <p v-if="blocked && !answerable" class="banner" role="status"><Icon name="lock" :size="14" /> {{ t('chat.bloqueado') }}</p>
      </Transition>
      <SubagentesStrip v-if="chat.loaded" :key="openSessionId || ''" :items="subagentes" :extra="abejasExtra" :conteo="abejasConteo" />
      <PreguntasDock
        v-if="paneId"
        ref="preguntas"
        :lotes="lotes"
        :chat-key="`s:${openSessionId || paneId}`"
        :hold="dockHold({ working, blocked })"
        :active="true"
        :send="(_l: LoteDock, text: string) => pickOption(text)"
      >
        <SessionComposer :pane-id="paneId" :label="label" :name="title" :blocked="blocked" :working="working" />
      </PreguntasDock>
    </div>
    <SeguirDesde ref="seguirDesde" :session-id="openSessionId ?? undefined" @sin-foco="focusComposer" />
  </section>
</template>

<style scoped>
.sess {
  position: relative;
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 100%;
  background: var(--bg);
  touch-action: pan-y;
}
.who-titles {
  min-width: 0;
}
.head :deep(.vh-start) {
  min-width: 0;
  flex: 1;
}
.head :deep(.vh-titles) {
  min-width: 0;
}
.crumb {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding: 8px var(--gutter) 0;
  font-size: var(--t-md);
  color: var(--text-3);
}
.crumb-back {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px 0 7px;
  border-radius: var(--r-sm);
  color: var(--text-2);
  font-weight: 550;
  box-shadow: var(--sombra-aro);
  transition: background 0.2s, color 0.2s, translate 0.35s var(--spring);
}
.crumb-back:hover {
  background: var(--surface-hover);
  color: var(--text);
}
.crumb-back:hover :deep(svg) {
  translate: -2px 0;
  transition: translate 0.35s var(--spring);
}
.crumb-path {
  display: flex;
  align-items: center;
  min-width: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}
.crumb-path li {
  display: flex;
  align-items: center;
  min-width: 0;
}
.crumb-path li + li::before {
  content: '›';
  margin: 0 7px;
  color: var(--text-4);
}
.crumb-here {
  color: var(--text-2);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.desktop .statline {
  padding-left: var(--gutter);
}
.plan-barra {
  flex: none;
  margin: 6px var(--gutter, 12px) 0;
}
.desktop .crumb + .head {
  padding-top: 8px;
}
.who {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
}
h1 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 600;
  font-size: var(--t-base);
  letter-spacing: -0.01em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.crumb-ws {
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.who-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  max-width: 100%;
  min-height: 44px;
  padding: 0;
  text-align: left;
  color: inherit;
  touch-action: manipulation;
}
.who-btn h1 {
  min-width: 0;
}
.who-chev {
  flex: none;
  margin-left: -4px;
  color: var(--text-4);
  rotate: 90deg;
  transition: rotate 0.25s var(--ease-out);
}
.who-btn[aria-expanded='true'] .who-chev {
  rotate: -90deg;
}
.where-row {
  padding: 6px 14px 0;
  font-size: var(--t-sm);
  color: var(--text-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.term-act {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 11px;
  border-radius: var(--r-md);
  font-size: var(--t-md);
  font-weight: 600;
  color: var(--text-2);
  box-shadow: var(--sombra-aro-2);
  transition: color 0.2s, background 0.2s, box-shadow 0.2s, opacity 0.2s, scale 0.35s var(--spring);
}
.term-act:hover:not(:disabled) {
  color: var(--text);
  background: var(--accent-soft);
  box-shadow: var(--sombra-aro-accent);
}
.term-act.on {
  color: var(--text);
  background: var(--accent-soft);
  box-shadow: var(--sombra-aro-accent);
}
.term-act .cnt {
  font-size: var(--t-xs);
  color: var(--text-3, var(--text-2));
}
.term-act:active:not(:disabled) {
  scale: var(--press-scale);
}
.term-act:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.term-act.vivo {
  color: var(--text);
  background: color-mix(in srgb, var(--accent-soft) 70%, transparent);
  box-shadow: var(--sombra-aro-accent);
}
.pc-aviso.err {
  color: var(--danger);
}
.pc-aviso {
  margin: 0;
  padding: 6px 14px;
  font-size: var(--t-sm);
  color: var(--text-3);
  text-align: center;
  background: var(--accent-soft);
  border-bottom: 1px solid var(--line);
}
@media (max-width: 1023px) {
  .head {
    flex-wrap: nowrap;
    padding-block: 4px;
    padding-top: max(4px, env(safe-area-inset-top));
  }
  .head :deep(.vh-start) {
    flex: 1 1 auto;
    gap: 6px;
  }
  /* No se reparte la falta con el título: si las acciones entran en su tope, se ven enteras; si no, se desplazan. */
  .head :deep(.vh-actions) {
    flex: 0 0 auto;
    min-width: 0;
    max-width: 45%;
    gap: 6px;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
  }
  .head :deep(.vh-actions)::-webkit-scrollbar {
    display: none;
  }
  .term-act span {
    display: none;
  }
  .term-act {
    width: 34px;
    padding: 0;
    justify-content: center;
  }
}

.scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  overflow-anchor: none;
}
.thread {
  width: 100%;
  margin: 0 auto;
  padding: 4px var(--gutter) 24px;
  box-sizing: border-box;
}
.thread :deep(.msg),
.thread :deep(.state),
.thread :deep(.blank),
.thread :deep(.pend),
.thread :deep(.working),
.thread :deep(.tool-group),
.thread :deep(.fotos),
.thread :deep(.compact-div),
.thread :deep(.dialog-card),
.thread :deep(.pedidos-chat) {
  max-width: var(--chat-max);
  margin-inline: auto;
  width: 100%;
}
.sentinel {
  height: 36px;
  display: grid;
  place-items: center;
}
.older {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: var(--t-xs);
  color: var(--text-4);
}
.spin {
  width: 11px;
  height: 11px;
  border-radius: var(--r-circulo);
  border: 1.5px solid var(--accent);
  border-right-color: transparent;
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to { transform: rotate(360deg); }
}

.state {
  padding: 10vh 0 24px;
}
.kicker {
  margin: 0 0 10px;
  font-size: var(--t-sm);
  font-weight: 600;
  color: var(--accent);
}
.kicker.err {
  color: var(--danger);
}
.state h2 {
  margin: 0 0 8px;
  font-family: var(--font-display);
  font-weight: 600;
  font-size: clamp(22px, 3.4vw, 30px);
  letter-spacing: -0.03em;
  line-height: 1.1;
}
.sub {
  margin: 0 0 20px;
  color: var(--text-3);
  max-width: 380px;
}
.btn {
  height: 34px;
  border-radius: var(--r-md);
  font-size: var(--t-md);
  color: var(--text-2);
  box-shadow: var(--sombra-aro-2);
  transition: color 0.2s, background 0.2s, scale 0.35s var(--spring);
}
.btn:hover {
  color: var(--text);
  background: var(--surface-hover);
}
.btn:active {
  scale: var(--press-scale);
}
.blank {
  margin: 8vh 0;
  text-align: center;
  font-size: var(--t-sm);
  color: var(--text-4);
}

.pend.sending :deep(.bubble),
.pend.sent :deep(.bubble) {
  opacity: 0.72;
}
.pend.failed :deep(.bubble) {
  border-color: var(--danger);
}
.pend-err {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  margin: 0 0 8px;
  font-size: var(--t-sm);
  color: var(--danger);
}
.pend-err span {
  min-width: 0;
  overflow-wrap: anywhere;
}
.pend-err button {
  flex: none;
  padding: 2px 4px;
  border-radius: var(--r-xs);
  color: var(--text-2);
  text-decoration: underline;
  text-underline-offset: 2px;
}
.pend-queue {
  margin: 0 0 8px;
  text-align: right;
  font-size: var(--t-sm);
  color: var(--text-4);
}
/* "En segundo plano · 2 agentes" no empuja los botones a 390 px: se recorta con puntos. */
.head-pill {
  max-width: min(52vw, 280px);
  min-width: 0;
}
/* En el celu la pastilla va compacta (solo el glifo; el estado queda en aria-label y title) para que el título se lea. */
.head-pill.corto { display: none; flex: none; max-width: none; }
@media (max-width: 640px) {
  .head-pill.largo { display: none; }
  .head-pill.corto { display: inline-flex; gap: 0; padding: 0; width: 22px; height: 22px; justify-content: center; border-radius: var(--r-circulo); }
  .head-pill.corto :deep(.text) {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
}
.loading {
  position: absolute;
  inset: 0;
  z-index: 1;
  pointer-events: none;
}
.load-leave-active { transition: opacity 0.3s var(--ease-out); }
.load-leave-to { opacity: 0; }

.dock {
  position: relative;
  width: 100%;
  max-width: var(--read-max);
  margin: 0 auto;
  padding: 8px var(--gutter) max(14px, env(safe-area-inset-bottom));
  box-sizing: border-box;
}
@media (max-width: 1023px) {
  .dock { padding: 6px var(--gutter) max(10px, env(safe-area-inset-bottom)); }
}
.dock :deep(.subs) {
  max-width: 100%;
}
.kb-open .dock {
  padding-bottom: 8px;
}
.banner {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 8px;
  padding: 9px 12px;
  border-radius: var(--r-12);
  font-size: var(--t-md);
  color: var(--st-blocked);
  background: var(--st-blocked-soft);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--st-blocked) 28%, transparent);
}
.rise-enter-active { transition: opacity 0.3s, transform 0.5s var(--spring); }
.rise-leave-active { transition: opacity 0.15s; }
.rise-enter-from { opacity: 0; transform: translateY(8px) scale(0.98); }
.rise-leave-to { opacity: 0; }
.jump {
  position: absolute;
  left: 50%;
  top: -40px;
  transform: translateX(-50%);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px;
  border-radius: var(--r-pill);
  font-size: var(--t-sm);
  background: var(--surface-2);
  box-shadow: var(--shadow-pop);
  color: var(--text-2);
}
.jump-enter-active { transition: opacity 0.2s, transform 0.45s var(--spring); }
.jump-leave-active { transition: opacity 0.15s, transform 0.2s; }
.jump-enter-from, .jump-leave-to { opacity: 0; transform: translate(-50%, 8px); }
</style>
