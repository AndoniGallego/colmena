<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { sessionDraft } from '../lib/drafts'
import { useDraft } from '../state/draft'
import { composerKeys, enterSends, newId, replyProblem, textoProblem } from '../lib/reply'
import {
  arrobaEn,
  barraEn,
  comandoDe,
  enModoComando,
  filtrarComandos,
  filtrarCorridos,
  insertarArchivo,
  insertarComando,
  type Arroba,
  type Opcion,
} from '../lib/composerPrefijos'
import { juntarComandos } from '../lib/comandosIntegrados'
import { validarComando } from '../lib/terminales'
import { buscarArchivos, comandosCorridos, correrComandoLibre, listarComandos } from '../api/composerApi'
import { ApiError } from '../api/types'
import { forgetVentana, guardVentana, openVentana, pinProblem, touchVentana, ventana, ventanaAbierta } from '../state/terminalWrite'
import { stopErr, stopOk, stopSession, stopping } from '../state/app'
import { sendFromSession, type PendingFile } from '../state/session'
import { useAttachments } from '../state/attachments'
import { useFileIntake } from '../state/pegar'
import { useVozInput } from '../state/voz'
import { finePointer, haptic } from '../motion'
import { autosizeArea, topeComposer } from '../lib/autosize'
import AttachButton from './AttachButton.vue'
import AttachChips from './AttachChips.vue'
import VozButton from './VozButton.vue'
import VozStrip from './VozStrip.vue'
import EnterKey from './EnterKey.vue'
import ArchivoPicker from './ArchivoPicker.vue'
import ListaPicker, { type FilaPicker } from './ListaPicker.vue'
import ComposerMenu, { type OpcionMenu } from './ComposerMenu.vue'
import TerminalPinSheet from './TerminalPinSheet.vue'
import Icon from './Icon.vue'
import { t } from '../i18n'

const props = defineProps<{ paneId: string; label: string; name: string; blocked: boolean; working: boolean }>()

const text = ref('')
const ta = ref<HTMLTextAreaElement | null>(null)
const att = useAttachments()
const corriendo = ref(false)
const comandoError = ref<string | null>(null)
const { voz, onKeydown: onVozKey } = useVozInput(ta, text, () => nextTick(autosize))
watch(() => props.paneId, () => voz.cancel())

const bang = computed(() => enModoComando(text.value))
const canSend = computed(() =>
  bang.value
    ? !props.blocked && !props.working && !voz.busy.value && !att.items.value.length && !!comandoDe(text.value) && !corriendo.value
    : !props.blocked && !voz.busy.value && !att.busy.value && !att.failed.value && !replyProblem(text.value, att.ids.value.length),
)
const keys = computed(() => composerKeys({ working: props.working, blocked: props.blocked, texto: text.value, files: att.items.value.length }))
const showStop = computed(() => keys.value.key === 'stop')
const intake = useFileIntake(att.add, () => props.blocked)
const problem = computed(() => (text.value.trim() && !bang.value ? textoProblem(text.value) : null))

function autosize() {
  const el = ta.value
  if (!el) return
  const line = parseFloat(getComputedStyle(el).lineHeight) || 21
  const celular = typeof matchMedia === 'function' && matchMedia('(max-width: 1023px)').matches
  autosizeArea(el, topeComposer(line, window.visualViewport?.height ?? window.innerHeight, celular))
}

const draft = useDraft(text, () => sessionDraft(props.paneId), () => nextTick(autosize))


const enter = ref<InstanceType<typeof EnterKey> | null>(null)

async function submit() {
  if (bang.value) return pedirComando(text.value)
  if (!canSend.value) return
  const value = text.value
  const files: PendingFile[] = att.items.value
    .filter((a) => a.status === 'ready' && a.id)
    .map((a) => ({ id: a.id!, name: a.name, kind: a.kind, preview: a.preview }))
  const previews = att.items.value.map((a) => a.preview).filter((u): u is string => !!u)
  enter.value?.fire()
  text.value = ''
  draft.clear()
  att.items.value = []
  nextTick(autosize)
  sendFromSession(props.paneId, props.label, value, files)
  previews.forEach((u) => setTimeout(() => URL.revokeObjectURL(u), 120_000))
}

async function stop() {
  if (stopping[props.paneId]) return
  haptic(10)
  if (await stopSession(props.paneId)) haptic([12, 40, 20])
}

function onKey(e: KeyboardEvent) {
  if (pickerKey(e) || listaKey(e)) return
  // Un comando es una sola línea: en modo ! Enter lo corre también en el celu.
  const envia = bang.value ? e.key === 'Enter' && !e.shiftKey && !e.isComposing : enterSends(e, finePointer(), keys.value.queues)
  if (!envia) return
  e.preventDefault()
  void submit()
}

// ---------- @archivo: elegir un archivo de la carpeta de la sesión ----------

const pickerId = computed(() => `archivos-${props.paneId.replace(/[^A-Za-z0-9_-]/g, '-')}`)
const arroba = ref<Arroba | null>(null)
const archivos = ref<string[]>([])
const recortado = ref(false)
const buscando = ref(false)
const buscarError = ref<string | null>(null)
const activo = ref(0)
const descartada = ref<number | null>(null)
let turno = 0
let espera: ReturnType<typeof setTimeout> | null = null

const pickerAbierto = computed(() => enfocado.value && !!arroba.value && descartada.value !== arroba.value.inicio && !props.blocked)
const activoId = computed(() => (pickerAbierto.value && archivos.value.length ? `${pickerId.value}-${activo.value}` : undefined))

function cerrarPicker() {
  arroba.value = null
  archivos.value = []
  buscarError.value = null
  buscando.value = false
  turno++
  if (espera) clearTimeout(espera)
}

function leerArroba() {
  const el = ta.value
  const a = el ? arrobaEn(text.value, el.selectionStart ?? text.value.length) : null
  if (!a) {
    descartada.value = null
    return cerrarPicker()
  }
  const cambio = a.q !== arroba.value?.q || a.inicio !== arroba.value?.inicio
  arroba.value = a
  if (!cambio || descartada.value === a.inicio) return
  if (espera) clearTimeout(espera)
  buscando.value = true
  const mio = ++turno
  espera = setTimeout(async () => {
    try {
      const out = await buscarArchivos(props.paneId, a.q)
      if (mio !== turno) return
      archivos.value = out.archivos
      recortado.value = out.recortado
      buscarError.value = null
      activo.value = 0
    } catch {
      if (mio !== turno) return
      archivos.value = []
      buscarError.value = t('chat.composer.archivosError')
    } finally {
      if (mio === turno) buscando.value = false
    }
  }, 150)
}

function elegir(ruta: string) {
  const a = arroba.value
  if (!a) return
  const out = insertarArchivo(text.value, a, ruta)
  text.value = out.texto
  cerrarPicker()
  nextTick(() => {
    const el = ta.value
    if (!el) return
    el.focus()
    el.setSelectionRange(out.cursor, out.cursor)
    autosize()
  })
}

function pickerKey(e: KeyboardEvent): boolean {
  if (!pickerAbierto.value || e.isComposing) return false
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    descartada.value = arroba.value!.inicio
    return true
  }
  // La lista que se ve es de otra consulta: ni elegir de ella ni mandar el mensaje con la @parcial hasta que llegue la nueva.
  // Tab nunca queda frenado: si la búsqueda se cuelga, tiene que poder salir de la caja.
  if (buscando.value && e.key === 'Tab') return false
  if (buscando.value && e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    return true
  }
  const n = archivos.value.length
  if (!n) return false
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    activo.value = (activo.value + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
    return true
  }
  if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) {
    e.preventDefault()
    elegir(archivos.value[activo.value])
    return true
  }
  return false
}

// ---------- /comando y sugerencias de !: lista del mismo estilo que la de @archivo ----------

const listaId = computed(() => `comandos-${props.paneId.replace(/[^A-Za-z0-9_-]/g, '-')}`)
const barra = ref<{ q: string } | null>(null)
const remotos = ref<Opcion[] | null>(null)
const remotosError = ref(false)
const cargandoComandos = ref(false)
const corridos = ref<string[] | null>(null)
const consulta = ref('')
const activoLista = ref(0)
const navegado = ref(false)
const listaDescartada = ref(false)
let remotosTurno = 0
let corridosTurno = 0
let eraBang = false

const comandosFiltrados = computed(() => (barra.value ? filtrarComandos(juntarComandos(remotos.value ?? []), barra.value.q) : []))
const corridosFiltrados = computed(() => (bang.value && corridos.value ? filtrarCorridos(corridos.value, comandoDe(text.value)) : []))

const filasLista = computed<FilaPicker[]>(() => {
  if (barra.value) {
    return comandosFiltrados.value.map((o) => ({
      clave: o.nombre,
      etiqueta: `/${o.nombre}`,
      detalle: o.descripcion,
      marca: t(`chat.composer.origen.${o.origen}`),
    }))
  }
  return corridosFiltrados.value.map((c) => ({ clave: c, etiqueta: c }))
})

// Si las filas cambian sin que cambie lo escrito (llega la carga, se reintenta, otra sesión), el activo no puede quedar afuera.
watch(
  () => filasLista.value.length,
  (n) => {
    if (activoLista.value >= n) activoLista.value = 0
  },
  { flush: 'sync' },
)

// Arranca en true: el foco lo da quien escribe antes de que se abra la lista; solo importa cuando se pierde.
const enfocado = ref(true)
const listaAbierta = computed(() => enfocado.value && !listaDescartada.value && !props.blocked && (!!barra.value || (bang.value && filasLista.value.length > 0)))
const listaActivoId = computed(() => (listaAbierta.value && filasLista.value.length ? `${listaId.value}-${activoLista.value}` : undefined))
const listaCargando = computed(() => !!barra.value && cargandoComandos.value)
const listaError = computed(() => (barra.value && remotosError.value ? t('chat.composer.comandosError') : null))
const listaPie = computed(() => (barra.value && comandosFiltrados.value.length >= 30 ? t('chat.composer.comandosRecortado') : null))

watch(
  () => props.paneId,
  () => {
    remotos.value = null
    remotosError.value = false
    cargandoComandos.value = false
    corridos.value = null
    remotosTurno++
    corridosTurno++
    eraBang = false
    listaDescartada.value = false
  },
)

async function cargarComandos() {
  if (remotos.value || cargandoComandos.value) return
  const mio = ++remotosTurno
  const pane = props.paneId
  cargandoComandos.value = true
  try {
    const lista = await listarComandos(pane)
    if (mio !== remotosTurno) return
    remotos.value = lista
    remotosError.value = false
  } catch {
    if (mio !== remotosTurno) return
    remotos.value = []
    remotosError.value = true
  } finally {
    if (mio === remotosTurno) cargandoComandos.value = false
  }
}

async function cargarCorridos() {
  const mio = ++corridosTurno
  try {
    const lista = await comandosCorridos(props.paneId)
    if (mio === corridosTurno) corridos.value = lista
  } catch {
    if (mio === corridosTurno) corridos.value = []
  }
}

function leerLista() {
  const el = ta.value
  const b = el && !bang.value ? barraEn(text.value, el.selectionStart ?? text.value.length) : null
  if (b && !barra.value && remotosError.value) remotos.value = null
  barra.value = b
  if (b) void cargarComandos()
  if (bang.value && !eraBang) {
    corridos.value = null
    void cargarCorridos()
  }
  eraBang = bang.value
  const q = b ? `/${b.q}` : bang.value ? `!${comandoDe(text.value)}` : ''
  if (q !== consulta.value) {
    consulta.value = q
    activoLista.value = 0
    navegado.value = false
  }
  if (!b && !bang.value) listaDescartada.value = false
}

function elegirLista(i: number) {
  if (barra.value) {
    const o = comandosFiltrados.value[i]
    if (!o) return
    pegar(insertarComando(text.value, o.nombre))
  } else {
    const c = corridosFiltrados.value[i]
    if (c === undefined) return
    pegar({ texto: `!${c}`, cursor: c.length + 1 })
  }
}

function pegar(out: { texto: string; cursor: number }) {
  text.value = out.texto
  nextTick(() => {
    const el = ta.value
    if (!el) return
    el.focus()
    el.setSelectionRange(out.cursor, out.cursor)
    autosize()
    leerLista()
  })
}

function listaKey(e: KeyboardEvent): boolean {
  if (!listaAbierta.value || e.isComposing) return false
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopPropagation()
    listaDescartada.value = true
    return true
  }
  const n = filasLista.value.length
  if (!n) return false
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    activoLista.value = (activoLista.value + (e.key === 'ArrowDown' ? 1 : n - 1)) % n
    navegado.value = true
    return true
  }
  if (e.shiftKey) return false
  if (e.key === 'Tab') {
    // En `!` la lista es solo una ayuda: Tab elige únicamente si se navegó con las flechas.
    if (!barra.value && !navegado.value) return false
    e.preventDefault()
    elegirLista(activoLista.value)
    return true
  }
  if (e.key !== 'Enter') return false
  // Sin haber usado las flechas, Enter solo completa si la primera fila empieza con lo escrito;
  // un `/compact` entero, o uno que no está en la lista, se manda tal cual. `!git` sin elegir corre lo escrito.
  const q = barra.value?.q.toLowerCase()
  const manda = q !== undefined
    ? comandosFiltrados.value.some((o) => o.nombre.toLowerCase() === q) || (!navegado.value && !comandosFiltrados.value[0].nombre.toLowerCase().startsWith(q))
    : !navegado.value
  if (manda) return false
  e.preventDefault()
  elegirLista(activoLista.value)
  return true
}

// ---------- botón de inserción: pone el prefijo y abre la lista ----------

const cajaVacia = computed(() => !text.value)
const dictando = computed(() => voz.busy.value)
const terminalOk = computed(() => cajaVacia.value && !props.working && !att.items.value.length && !dictando.value)
const pistasMenu = computed(() => ({
  archivo: t('chat.composer.menuArchivoNoComando'),
  terminal: !cajaVacia.value ? undefined : props.working ? t('chat.composer.comandoTrabajando') : att.items.value.length ? t('chat.composer.comandoConAdjuntos') : undefined,
}))

function desdeMenu(tipo: OpcionMenu) {
  const el = ta.value
  let cursor: number
  if (tipo === 'archivo') {
    const pos = el?.selectionStart ?? text.value.length
    const antes = text.value.slice(0, pos)
    const sep = antes && !/\s$/.test(antes) ? ' ' : ''
    text.value = `${antes}${sep}@${text.value.slice(pos)}`
    cursor = pos + sep.length + 1
  } else {
    if (text.value) return
    text.value = tipo === 'comandos' ? '/' : '!'
    cursor = 1
  }
  listaDescartada.value = false
  descartada.value = null
  nextTick(() => {
    const campo = ta.value
    if (!campo) return
    campo.focus()
    campo.setSelectionRange(cursor, cursor)
    autosize()
    leerArroba()
    leerLista()
  })
}

function alPerderFoco() {
  enfocado.value = false
  draft.flush()
}

function onInput() {
  autosize()
  comandoError.value = null
  leerArroba()
  leerLista()
}

function onCursor(e: Event) {
  if (e instanceof KeyboardEvent && !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
  leerArroba()
  leerLista()
}

// ---------- !comando: corre en la terminal de la sesión, con el PIN de escritura ----------

const pin = ref({ open: false, busy: false, error: null as string | null, lockedUntil: null as number | null })
let pendiente: string | null = null
onMounted(guardVentana)

function pedirComando(valor: string) {
  if (props.blocked || corriendo.value || voz.busy.value) return
  if (props.working) {
    comandoError.value = t('chat.composer.comandoTrabajando')
    return
  }
  if (att.items.value.length) {
    comandoError.value = t('chat.composer.comandoConAdjuntos')
    return
  }
  const comando = comandoDe(valor).normalize('NFC')
  const malo = comando ? validarComando(comando) : t('chat.composer.vacio')
  if (malo) {
    comandoError.value = malo
    return
  }
  comandoError.value = null
  if (!ventanaAbierta.value) {
    pendiente = valor
    pin.value = { open: true, busy: false, error: null, lockedUntil: null }
    return
  }
  void correr(valor)
}

async function correr(valor: string) {
  corriendo.value = true
  try {
    await correrComandoLibre({ id: newId(), pane_id: props.paneId, comando: comandoDe(valor).normalize('NFC') }, ventana.token)
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) {
      forgetVentana()
      pendiente = valor
      pin.value = { open: true, busy: false, error: t('chat.composer.comandoPinVencido'), lockedUntil: null }
    } else {
      comandoError.value = e instanceof ApiError && e.detail ? e.detail : t('chat.composer.comandoNoSalio')
    }
    return
  } finally {
    corriendo.value = false
  }
  touchVentana()
  enter.value?.fire()
  if (text.value === valor) {
    text.value = ''
    draft.clear()
    nextTick(autosize)
  }
}

async function onPin(valor: string) {
  pin.value.busy = true
  pin.value.error = null
  try {
    await openVentana(valor)
  } catch (e) {
    const p = pinProblem(e)
    pin.value.error = p.message
    pin.value.lockedUntil = p.retryAfter ? Date.now() + p.retryAfter * 1000 : null
    if (e instanceof ApiError && e.status === 403) pin.value.open = false
    pin.value.busy = false
    return
  }
  pin.value = { open: false, busy: false, error: null, lockedUntil: null }
  const siguiente = pendiente
  pendiente = null
  if (siguiente) void correr(siguiente)
}

function cancelarPin() {
  pin.value.open = false
  pendiente = null
}
</script>

<template>
  <div
    class="composer"
    :class="{ blocked }"
    @click.stop
    @keydown="onVozKey"
    @dragenter="intake.onDragEnter"
    @dragover="intake.onDragOver"
    @dragleave="intake.onDragLeave"
    @drop="intake.onDrop"
  >
    <VozStrip v-if="voz.available.value" :voz="voz" />
    <p v-if="bang" class="modo-comando" role="status">
      <Icon name="terminal" :size="14" />
      <strong>{{ t('chat.composer.modoComando') }}</strong>
      <span>{{ t('chat.composer.modoComandoAyuda') }}</span>
    </p>
    <form class="field" :class="{ bang }" @submit.prevent="submit">
      <ArchivoPicker
        v-if="pickerAbierto"
        :id="pickerId"
        :archivos="archivos"
        :activo="activo"
        :cargando="buscando"
        :recortado="recortado"
        :error="buscarError"
        @elegir="elegir"
        @marcar="activo = $event"
      />
      <ListaPicker
        v-if="listaAbierta"
        :id="listaId"
        :label="barra ? t('chat.composer.comandos') : t('chat.composer.corridos')"
        :filas="filasLista"
        :activo="activoLista"
        :cargando="listaCargando"
        :buscando="t('chat.composer.comandosBuscando')"
        :vacio="barra ? t('chat.composer.comandosVacio') : undefined"
        :error="listaError"
        :pie="barra ? listaPie : t('chat.composer.corridosPie')"
        @elegir="elegirLista"
        @marcar="activoLista = $event"
      />
      <AttachChips :items="att.items.value" :notice="att.notice.value" @remove="att.remove" @retry="att.retry" />
      <div class="acciones">
        <AttachButton :disabled="blocked" :count="att.items.value.length" @pick="att.add" />
        <ComposerMenu
          :disabled="blocked || dictando"
          :comandos-ok="cajaVacia"
          :terminal-ok="terminalOk"
          :archivo-ok="!bang"
          :pistas="pistasMenu"
          @elegir="desdeMenu"
        />
      </div>
      <textarea
        ref="ta"
        v-model="text"
        rows="1"
        :disabled="blocked"
        :placeholder="blocked ? t('chat.composer.esperando') : keys.queues ? t('chat.composer.encolar') : t('chat.composer.escribi')"
        :aria-label="t('chat.composer.escribirA', { name })"
        :aria-autocomplete="bang && !listaAbierta ? undefined : 'list'"
        :aria-controls="listaAbierta && filasLista.length ? listaId : pickerAbierto && archivos.length ? pickerId : undefined"
        :aria-activedescendant="listaActivoId ?? activoId"
        :spellcheck="bang ? 'false' : undefined"
        enterkeyhint="send"
        @input="onInput"
        @click="onCursor"
        @keyup="onCursor"
        @focus="enfocado = true"
        @blur="alPerderFoco"
        @keydown="onKey"
        @paste="intake.onPaste"
      />
      <EnterKey
        ref="enter"
        :mode="showStop ? 'stop' : 'send'"
        :tone="showStop ? 'danger' : 'accent'"
        :disabled="showStop ? !!stopping[paneId] : !canSend"
        :busy="showStop ? !!stopping[paneId] : att.busy.value || corriendo"
        :label="bang ? t('chat.composer.correr') : att.busy.value ? t('chat.composer.subiendo') : t('chat.composer.enviar')"
        :stop-label="t('chat.composer.frenar')"
        :title="showStop ? t('chat.composer.frenarTitulo') : undefined"
        @stop="stop"
      >
        <VozButton v-if="voz.available.value" :voz="voz" :disabled="blocked" fill />
      </EnterKey>
      <Transition name="drop">
        <div v-if="intake.dragging.value" class="drop" aria-hidden="true"><Icon name="clip" :size="16" /> {{ t('chat.composer.soltar') }}</div>
      </Transition>
    </form>
    <p v-if="comandoError" class="note" role="alert"><Icon name="warn" :size="12" /> {{ comandoError }}</p>
    <p v-if="problem" class="note" role="alert"><Icon name="warn" :size="12" /> {{ problem }}</p>
    <p v-if="stopErr[paneId]" class="note" role="alert"><Icon name="warn" :size="12" /> {{ stopErr[paneId] }}</p>
    <p v-if="stopOk[paneId]" class="help" role="status">{{ t('chat.composer.frenada') }}</p>
    <TerminalPinSheet
      :open="pin.open"
      :busy="pin.busy"
      :error="pin.error"
      :locked-until="pin.lockedUntil"
      :note="t('chat.composer.comandoPinNota')"
      @submit="onPin"
      @close="cancelarPin"
    />
  </div>
</template>

<style scoped>
.composer {
  display: grid;
  gap: 4px;
}
.field {
  position: relative;
}
.drop {
  position: absolute;
  inset: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border-radius: inherit;
  pointer-events: none;
  color: var(--accent);
  font-size: var(--t-lg);
  font-weight: 600;
  background: color-mix(in srgb, var(--surface) 82%, transparent);
  box-shadow: inset 0 0 0 2px var(--accent-line);
  outline: 1.5px dashed var(--accent);
  outline-offset: -7px;
  backdrop-filter: blur(2px);
}
.drop-enter-active, .drop-leave-active { transition: opacity 0.18s; }
.drop-enter-from, .drop-leave-to { opacity: 0; }
.field {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: stretch;
  gap: 4px;
  padding: 5px 5px 2px 5px;
  border-radius: var(--r-card);
  background: var(--surface);
  border: 1px solid var(--line-2);
  transition: border-color 0.25s, box-shadow 0.35s var(--ease-out), opacity 0.2s;
}
.field:focus-within {
  border-color: var(--accent-line);
  box-shadow: var(--sombra-foco-suave);
}
.acciones {
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  /* La pollera de la tecla (3px) + el mismo aire que hay entre el micrófono y Enviar. */
  gap: 8px;
  padding-bottom: 3px;
}
@media (min-width: 1024px) {
  .acciones { gap: 7px; }
}
.blocked .field {
  opacity: 0.55;
}
textarea {
  flex: 1;
  min-width: 0;
  resize: none;
  border: 0;
  outline: none !important;
  background: none;
  color: var(--text);
  font: inherit;
  font-size: var(--t-base);
  line-height: 1.5;
  padding: 7px 4px;
  min-height: 72px;
}
@media (min-width: 1024px) {
  textarea { min-height: 62px; }
}
/* En celular el tope es el 40% del alto visible y el resto se desplaza dentro, con el cursor a la vista. */
@media (max-width: 1023px) {
  textarea {
    max-height: 40dvh;
    overflow-y: auto;
    overscroll-behavior: contain;
    scroll-padding-block: 7px;
  }
}
.field.bang {
  border-color: var(--miel);
}
.field.bang:focus-within {
  box-shadow: var(--sombra-foco-miel);
}
.bang textarea {
  font-family: var(--font-mono);
}
.modo-comando {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 2px 6px;
  margin: 0 6px;
  font-size: var(--t-sm);
  color: var(--text-3);
}
.modo-comando :deep(svg) {
  align-self: center;
  color: var(--miel);
}
.modo-comando strong {
  color: var(--text);
  font-weight: 600;
}
textarea::placeholder {
  color: var(--text-4);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
textarea:disabled {
  cursor: not-allowed;
}
.help {
  margin: 0 6px;
  font-size: var(--t-sm);
  color: var(--text-3);
}
.note {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 4px;
  font-size: var(--t-sm);
  color: var(--danger);
}
</style>
