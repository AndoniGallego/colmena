<script setup lang="ts">
import { t } from '../../i18n'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { debeFundirTextoResumen, partesResumen, textoResumen } from '../../lib/notchCeldas'
import {
  claveAvisoNotch,
  cerrarTrasBlur,
  GRACIA_BLUR_MS,
  reducirFocoNotch,
  type AccionFocoNotch,
} from '../../lib/notchFoco'
import { esCampoTextoNotch } from '../../lib/notchTeclado'
import { iniciarIdiomaNotch } from '../../lib/idiomaNotch'
import { crearPuente, escuchar as escucharApp, escucharDato } from '../../lib/notchPuente'
import { crearReporteConexion, iniciarRegistroNotch } from '../../lib/registroPuente'
import {
  type AccionPuerta,
  accionAlAbrirReunion,
  contarNuevas,
  PUERTA_CERRADA,
  reducirPuerta,
  reunionViva,
} from '../../lib/notchReunionVentana'
import { PUERTA_S } from '../../lib/reunionVuelo'
import { useNow } from '../../lib/time'
import { auth, boardState, pcNudoActivo } from '../../state/app'
import {
  abrirColmena,
  abrirReunion,
  abrirSesion,
  alternarPanel,
  cerrarPanel,
  cerrarReunion,
  enVivo,
  modo,
  sesiones,
  puente,
  setPuente,
  iniciarEscuchaNotas,
  iniciarContadorBandeja,
} from '../../state/notch'
import { brilloPillDesdeAviso, ETIQUETA_AVISO } from '../../lib/notchAvisos'
import { reunion, terminar as terminarReunion } from '../../state/reunion'
import { avisoActual, cerrarAviso, iniciarAvisosNotch } from '../../state/notchAvisos'
import { initUsoNotch } from '../../state/usoNotch'
import { iniciarToastAvisos } from '../../state/toastAvisos'
import { iniciarResumenVisible, resumenVisible } from '../../state/notchResumen'
import { initPedidosPestana } from '../../state/pedidosPestana'
import { enfocarBarra, textoBarra } from '../../state/notchBarra'
import { gsap, isSoft, useGsap } from '../../motion'
import BrandMark from '../BrandMark.vue'
import NotchEnjambre from './NotchEnjambre.vue'
import { escalaInicialLogo, LADO_CERRADO, LADO_COLMENA, LADO_PANEL } from '../../lib/enjambreMotor'
import { morph } from '../../lib/notchMovimiento'
import { caraDelNotch } from '../../lib/enjambreCara'
import { abejas, urgente } from '../../state/notchEnjambre'
import NotchLogin from './NotchLogin.vue'
import NotchAviso from './NotchAviso.vue'
import NotchCabecera from './NotchCabecera.vue'
import { buenDia } from '../../state/notchEstado'
import NotchBarra from './NotchBarra.vue'
import NotchPanel from './NotchPanel.vue'
import NotchReunion from './NotchReunion.vue'
import NotchPill from './NotchPill.vue'
import NotchReunionChip from './NotchReunionChip.vue'

const now = useNow()
const foco = ref(false)
const lbl = ref<HTMLElement | null>(null)
const marca = ref<HTMLElement | null>(null)
const { run } = useGsap()

/** Con una reunión escuchando, la cara del notch lo dice aunque esté cerrado. */
const cara = computed(() => caraDelNotch(auth.value, enVivo.value))
const escuchando = computed(() => reunion.value.estado === 'escuchando')
const reunionEnCurso = computed(() => reunion.value.estado === 'escuchando' || reunion.value.estado === 'pausada')

const partes = computed(() => partesResumen(resumenVisible.value))
/**
 * Cerrado y en orden, el notch es una colmena redonda: el logo del panal con la luz de las sesiones, sin texto ni
 * números (el resumen queda en la etiqueta accesible de la colmena; si alguien espera, el centro late en miel). Login o sin conexión siguen siendo una pastilla con
 * texto: son excepciones que hay que poder leer.
 */
const circular = computed(() => modo.value === 'cerrado' && auth.value === 'ready')
/** La cara se anuncia con el resumen ("Colmena: 1 Te toca, 3 Trabajando"): cerrada no tiene texto visible. */
const etiquetaCara = computed(() => {
  const r = partes.value.map((p) => p.texto).join(', ')
  return r ? `${t('notch.pill.colmena')}: ${r}` : t('notch.pill.colmena')
})
/** El anillo que suelta una acción del panel late (lo pide NotchCabecera, lo dibuja NotchEnjambre). */
const latido = ref<{ lugar: number; n: number } | null>(null)

const etiquetaAviso = computed(() =>
  auth.value === 'ready' && modo.value === 'aviso' && avisoActual.value
    ? ETIQUETA_AVISO[avisoActual.value.kind]
    : '',
)

const brilloPill = computed(() =>
  brilloPillDesdeAviso(auth.value, modo.value, avisoActual.value),
)
let textoResumenAnterior = ''

function aplicarFoco(accion: AccionFocoNotch) {
  foco.value = reducirFocoNotch(foco.value, accion)
}

function onAlternar() {
  aplicarFoco({ tipo: 'alternar', eraPanel: modo.value === 'panel' || modo.value === 'reunion' })
  alternarPanel()
}

function onEsc(e: KeyboardEvent) {
  if (e.key !== 'Escape' || (modo.value !== 'panel' && modo.value !== 'reunion')) return
  if (esCampoTextoNotch(e.target)) return
  aplicarFoco({ tipo: 'esc' })
  if (modo.value === 'reunion') cerrarReunion()
  else cerrarPanel()
}

/** El panel abierto (no un aviso ni la reunión): es cuando la barra está en el pie. */
const panelEnCuerpo = computed(
  () =>
    auth.value === 'ready' &&
    !(modo.value === 'aviso' && avisoActual.value) &&
    modo.value !== 'reunion',
)
const sinConexion = computed(() => boardState.value.connection === 'reconnecting')

/** Una tecla que escribe algo (AltGr incluido, que en Windows llega como Ctrl+Alt); el espacio no arranca un mensaje. */
function escribeAlgo(e: KeyboardEvent): boolean {
  if (e.key.length !== 1 || e.key === ' ' || e.isComposing || e.metaKey) return false
  const altGr = e.getModifierState?.('AltGraph') ?? false
  return altGr || (!e.ctrlKey && !e.altKey)
}

/** Tipear para escribir (5.5): con el panel abierto por Ando y ningún campo enfocado, la tecla va a la barra. */
function onTipear(e: KeyboardEvent) {
  if (e.defaultPrevented || modo.value !== 'panel' || !foco.value || !panelEnCuerpo.value || sinConexion.value) return
  if (esCampoTextoNotch(e.target) || !escribeAlgo(e)) return
  e.preventDefault()
  textoBarra.value += e.key
  enfocarBarra.value++
}

// El atajo Escribir (o tipear) lleva el cursor a la barra: la ventana tiene que tomar el foco.
watch(enfocarBarra, () => aplicarFoco({ tipo: 'escribir' }))

/** Con la reunión en marcha la sigue la ventana "Reunión": el notch no se expande a esa vista. */
function onAbrirReunion() {
  if (accionAlAbrirReunion({ estadoReunion: reunion.value.estado, enPrograma: puente().enPrograma }) === 'mostrar_ventana') {
    abrirPuerta()
    puente().mostrarReunion(!isSoft())
    if (modo.value === 'panel') cerrarPanel()
    return
  }
  abrirReunion()
}

// ---------- ventana Reunión guardada en el notch ----------
/** La ventana "Reunión" está guardada en el notch: la cara muestra su pastilla. */
const enNotch = ref(false)
/** Líneas que ya estaban al guardarla: el contador cuenta solo las que llegan después. */
const vistas = ref<Set<string>>(new Set())
const nuevas = computed(() => (enNotch.value ? contarNuevas(reunion.value.lineas, vistas.value) : 0))

/** La puerta giratoria de la pastilla: la abejita entra por el frente y la pastilla queda en el dorso. */
const puerta = ref(PUERTA_CERRADA)
let giro: ReturnType<typeof setTimeout> | null = null
const moverPuerta = (a: AccionPuerta) => (puerta.value = reducirPuerta(puerta.value, a))

function alEnNotch(v: boolean) {
  if (v && !enNotch.value) vistas.value = new Set(reunion.value.lineas.map((l) => l.id))
  enNotch.value = v
  moverPuerta(v ? 'en_notch' : 'fuera')
}

/** La puerta gira de vuelta para dejar salir la abejita; al terminar de girar, la pastilla se va. */
function abrirPuerta() {
  moverPuerta('tocar')
  if (!puerta.value.sale) return
  if (giro !== null) clearTimeout(giro)
  giro = setTimeout(
    () => {
      giro = null
      moverPuerta('girada')
    },
    isSoft() ? 0 : PUERTA_S * 1000,
  )
}

function onChip(punto: [number, number]) {
  // Mientras la abejita llega (frente) o la puerta ya gira para salir, el toque no hace nada.
  if (puerta.value.cara !== 'dorso' || puerta.value.sale) return
  abrirPuerta()
  puente().mostrarReunion(!isSoft(), punto)
}

watch(
  () => reunionViva(reunion.value.estado),
  (viva) => {
    // Al terminar, y también al empezar otra: no queda una puerta de la reunión anterior. Si la app ya dijo
    // que la ventana está guardada (el estado de la reunión llegó después, al recargar), queda la pastilla.
    if (!viva) enNotch.value = false
    puerta.value = viva && enNotch.value ? reducirPuerta(PUERTA_CERRADA, 'en_notch') : PUERTA_CERRADA
  },
)

watch(
  () => reunionViva(reunion.value.estado) && puente().enPrograma,
  (viva) => {
    if (viva) cerrarReunion()
  },
)

/** El logo crece desde el círculo al abrir y se achica al cerrar, al ritmo de la pastilla (solo el lienzo: el hueco
 *  ya tiene su tamaño final y las cuentas de la cabecera lo miden a él). */
watch(
  modo,
  (m, prev) => {
    const desde = escalaInicialLogo(prev, m)
    const lienzo = marca.value?.querySelector<HTMLElement>('.notch-enjambre')
    if (desde === null || !lienzo || isSoft()) return
    const { duration, ease } = morph(false)
    gsap.fromTo(lienzo, { scale: desde }, { scale: 1, duration, ease, overwrite: 'auto', clearProps: 'transform' })
  },
  { flush: 'post' },
)

// El WebSocket del tablero ya sabe si la notebook responde: 'connecting' no informa nada.
const reportarConexion = crearReporteConexion()
watch(
  () => boardState.value.connection,
  (c) => {
    if (c === 'live') reportarConexion(true)
    else if (c === 'reconnecting') reportarConexion(false)
  },
  { immediate: true },
)

let blurTimer: ReturnType<typeof setTimeout> | undefined

function onBlur() {
  clearTimeout(blurTimer)
  blurTimer = setTimeout(() => {
    if (document.hasFocus()) return
    aplicarFoco({ tipo: 'blur' })
    if (cerrarTrasBlur(modo.value, false, reunionEnCurso.value)) {
      if (modo.value === 'reunion') cerrarReunion()
      else cerrarPanel()
    }
  }, GRACIA_BLUR_MS)
}

const sesionAviso = computed(() => {
  const id = avisoActual.value?.session_id
  if (!id) return null
  return sesiones.value.find((s) => s.session_id === id) ?? null
})

/** Tocar el aviso, la reunión o la guía devuelve el foco a la ventana (en Windows, para poder escribir). */
function onAvisoPointerDown() {
  aplicarFoco({ tipo: 'aviso_tocado' })
}

function abrirDesdeAviso(sid: string) {
  abrirSesion(sid)
  cerrarAviso()
}

function abrirColmenaDesdeAviso() {
  abrirColmena()
  cerrarAviso()
}

let detenerRegistro: () => void = () => {}
let detenerContador: () => void = () => {}
let detenerIdioma: () => void = () => {}

onMounted(() => {
  document.documentElement.classList.add('notch')
  setPuente(crearPuente())
  detenerIdioma = iniciarIdiomaNotch()
  detenerRegistro = iniciarRegistroNotch()
  iniciarEscuchaNotas()
  initUsoNotch()
  // La ventana "Reunión" no tiene el lector: el cierre (que vuelca la cola de texto) lo hace el notch.
  void escucharApp('reunion-terminar-pedido', () => void terminarReunion())
  void escucharDato('reunion-en-notch', (p) => alEnNotch(p === true))
  void escucharDato('reunion-puerta', (p) => {
    if (p === 'llega') moverPuerta('llega')
  })
  void puente()
    .ventanaEnNotch()
    .then(alEnNotch)
    .catch(() => undefined)
  iniciarAvisosNotch()
  iniciarToastAvisos()
  detenerContador = iniciarContadorBandeja()
  initPedidosPestana()
  iniciarResumenVisible()
  window.addEventListener('keydown', onEsc)
  window.addEventListener('keydown', onTipear)
  window.addEventListener('blur', onBlur)
})

onBeforeUnmount(() => {
  if (giro !== null) clearTimeout(giro)
  detenerRegistro()
  detenerContador()
  detenerIdioma()
  clearTimeout(blurTimer)
  document.documentElement.classList.remove('notch')
  window.removeEventListener('keydown', onEsc)
  window.removeEventListener('keydown', onTipear)
  window.removeEventListener('blur', onBlur)
})

watch(modo, (m) => {
  aplicarFoco({ tipo: 'modo_cambio', modo: m })
})

watch(avisoActual, (a, prev) => {
  aplicarFoco({
    tipo: 'aviso_cambio',
    clave: claveAvisoNotch(a),
    claveAnterior: claveAvisoNotch(prev),
  })
})

function reposarLbl() {
  if (!lbl.value) return
  gsap.killTweensOf(lbl.value)
  gsap.set(lbl.value, { opacity: 1, y: 0 })
}

watch(
  resumenVisible,
  (r) => {
    const next = textoResumen(r)
    const prev = textoResumenAnterior
    textoResumenAnterior = next
    if (!lbl.value) return
    if (!debeFundirTextoResumen(prev, next, isSoft())) {
      run(reposarLbl)
      return
    }
    run(() => {
      gsap.killTweensOf(lbl.value)
      gsap.to(lbl.value, {
        opacity: 0,
        y: -5,
        duration: 0.15,
        overwrite: 'auto',
        onComplete: () => {
          gsap.fromTo(lbl.value!, { opacity: 0, y: 5 }, { opacity: 1, y: 0, duration: 0.3, ease: 'power2.out', overwrite: 'auto' })
        },
      })
    })
  },
  { flush: 'post' },
)
</script>

<template>
  <NotchPill
    :modo="modo"
    :circular="circular"
    :etiqueta="etiquetaCara"
    :foco="foco"
    :brillo="brilloPill"
    :escuchando="escuchando"
    :ocultar-escucha="enNotch"
    @alternar="onAlternar"
  >
    <template #extra>
      <NotchReunionChip
        v-if="puerta.visible && reunionViva(reunion.estado) && auth === 'ready'"
        :nuevas="nuevas"
        :cara="puerta.cara"
        @abrir="onChip"
      />
    </template>
    <template #cara>
      <span ref="marca" class="mark-wrap" :class="{ grande: modo === 'panel', chica: modo === 'cerrado' }">
        <BrandMark
          v-if="cara.tipo === 'cargando'"
          :size="50"
          :loader="true"
          :intro="false"
        />
        <NotchEnjambre
          v-else-if="cara.tipo === 'enjambre'"
          :abejas="abejas"
          :urgente="urgente"
          :live="cara.live"
          :resumen="textoResumen(resumenVisible)"
          :latido="latido"
          :lado="modo === 'panel' ? LADO_PANEL : modo === 'cerrado' ? LADO_CERRADO : LADO_COLMENA"
          :cerrado="modo !== 'panel'"
        />
      </span>
      <span v-if="auth === 'login'" class="lbl">{{ t('notch.app.entraPin') }}</span>
      <span v-else-if="auth === 'forbidden' || auth === 'offline'" class="lbl">{{ t('notch.app.sinConexion') }}</span>
      <span
        v-else-if="etiquetaAviso"
        class="lbl lbl-aviso"
        :class="`k-${avisoActual!.kind}`"
      >
        <span class="k-dot" aria-hidden="true" />{{ etiquetaAviso }}
      </span>
      <span v-else-if="!circular" ref="lbl" class="lbl">
        <template v-if="modo === 'panel' && buenDia">{{ t('notch.panel.buenDia') }}</template>
        <template v-else-if="!partes.length">{{ t('notch.resumen.tranquilo') }}</template>
        <template v-else>
          <template v-for="(p, i) in partes" :key="i">
            <b v-if="p.alerta" class="need">{{ p.texto }}</b>
            <b v-else>{{ p.texto }}</b>
            <span v-if="i < partes.length - 1" class="sep" aria-hidden="true">·</span>
          </template>
        </template>
      </span>
    </template>
    <template #cuerpo>
      <NotchLogin v-if="auth === 'login'" />
      <NotchAviso
        v-else-if="auth === 'ready' && modo === 'aviso' && avisoActual"
        :aviso="avisoActual"
        :sesion="sesionAviso"
        :now="now"
        @pointerdown="onAvisoPointerDown"
        @cerrar="cerrarAviso"
        @abrir-sesion="abrirDesdeAviso"
        @abrir-colmena="abrirColmenaDesdeAviso"
      />
      <NotchReunion v-else-if="auth === 'ready' && modo === 'reunion'" @pointerdown="onAvisoPointerDown" />
      <NotchPanel
        v-else-if="auth === 'ready'"
        :sesiones="sesiones"
        :now="now"
        :sin-conexion="sinConexion"
        @abrir-sesion="abrirSesion"
      />
    </template>
    <template v-if="modo === 'panel' && auth === 'ready'" #acciones>
      <NotchCabecera
        :reunion-disponible="pcNudoActivo"
        :ocupados="abejas.map((a) => a.lugar)"
        @suelta="(lugar: number) => (latido = { lugar, n: (latido?.n ?? 0) + 1 })"
        @abrir-colmena="abrirColmena"
        @abrir-reunion="onAbrirReunion"
      />
    </template>
    <template v-if="panelEnCuerpo" #pie>
      <NotchBarra :sin-conexion="sinConexion" />
    </template>
  </NotchPill>
</template>

<style>
html.notch,
html.notch[data-theme='dark'],
html.notch[data-theme='light'] {
  color-scheme: normal;
}
html.notch,
html.notch body {
  background: transparent;
  overflow: hidden;
}
html.notch body::after {
  display: none;
}
html.notch .fx-layer {
  display: none;
}
/* Regla base: todo lo clicable del notch muestra la manito. Con :where no pesa nada,
   así cada componente puede pedir otro cursor (por ejemplo, una fila que no se abre). */
:where(html.notch)
  :where(button, [role='button'], a[href], summary, label[for], select, input[type='checkbox'], input[type='radio']):not(
    :disabled,
    [aria-disabled='true']
  ) {
  cursor: pointer;
}
</style>

<style scoped>
.mark-wrap {
  --mark-ink: var(--text);
  --mark-lit: var(--accent);
  --mark-dim: color-mix(in srgb, var(--text) 15%, transparent);
  --mark-alert: var(--st-blocked);
  width: 50px;
  height: 50px;
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
}
/* Cerrado, la colmena mide LADO_CERRADO (lib/enjambreMotor.ts): el círculo queda de 44 px, como la pastilla de antes. */
.mark-wrap.chica {
  width: 36px;
  height: 36px;
}
/* En el panel abierto la colmena es el logo, arriba y al centro: 54 px (LADO_PANEL en lib/enjambreMotor.ts). */
.mark-wrap.grande {
  width: 54px;
  height: 54px;
}
.lbl {
  font-size: 0.84rem;
  color: var(--text-2);
  white-space: nowrap;
}
.lbl b {
  color: var(--text);
  font-weight: 600;
}
.lbl b.need {
  color: var(--st-blocked);
}
.sep {
  padding-inline: 0.28em;
  color: var(--text-3);
  font-weight: 400;
}
.lbl-aviso {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  color: var(--text);
  font-weight: 600;
  letter-spacing: 0.01em;
}
.lbl-aviso.k-done {
  --k: var(--st-done);
}
.lbl-aviso.k-asks {
  --k: var(--st-working);
}
.lbl-aviso.k-blocked {
  --k: var(--st-blocked);
}
.k-dot {
  width: 7px;
  height: 7px;
  border-radius: var(--r-circulo);
  background: var(--k);
  box-shadow:
    0 0 0 3px color-mix(in srgb, var(--k) 18%, transparent),
    0 0 10px var(--k);
}
</style>
