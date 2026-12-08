<script setup lang="ts">
import { idioma, t } from '../../i18n'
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
import { guiaMontada } from '../../lib/notchGuia'
import { avisarIdioma, crearPuente, escuchar as escucharApp, escucharDato } from '../../lib/notchPuente'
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
import { vaciarCola } from '../../lib/notasCola'
import { auth, boardState, pcNudoActivo } from '../../state/app'
import { crearNota, pendientes } from '../../state/notas'
import {
  abrirColmena,
  abrirReunion,
  abrirSesion,
  alternarPanel,
  celdas,
  cerrarGuia,
  cerrarNotas,
  cerrarPanel,
  cerrarReunion,
  enVivo,
  grupos,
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
import { iniciarToastAvisos } from '../../state/toastAvisos'
import { iniciarResumenVisible, resumenVisible } from '../../state/notchResumen'
import { initPedidosPestana } from '../../state/pedidosPestana'
import { gsap, isSoft, useGsap } from '../../motion'
import LogoPanal from '../logo/LogoPanal.vue'
import NotchLogin from './NotchLogin.vue'
import NotchAviso from './NotchAviso.vue'
import NotchCaptura from './NotchCaptura.vue'
import NotchGuia from './NotchGuia.vue'
import NotchNotas from './NotchNotas.vue'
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
const escuchando = computed(() => reunion.value.estado === 'escuchando')
const reunionEnCurso = computed(() => reunion.value.estado === 'escuchando' || reunion.value.estado === 'pausada')

const partes = computed(() => partesResumen(resumenVisible.value))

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
  aplicarFoco({ tipo: 'alternar', eraPanel: modo.value === 'panel' || modo.value === 'reunion' || modo.value === 'guia' })
  alternarPanel()
}

function onEsc(e: KeyboardEvent) {
  if (e.key !== 'Escape' || (modo.value !== 'panel' && modo.value !== 'notas' && modo.value !== 'reunion' && modo.value !== 'guia')) return
  if (esCampoTextoNotch(e.target)) return
  aplicarFoco({ tipo: 'esc' })
  if (modo.value === 'notas') cerrarNotas()
  else if (modo.value === 'guia') cerrarGuia()
  else if (modo.value === 'reunion') cerrarReunion()
  else cerrarPanel()
}

function onCerrarGuia() {
  aplicarFoco({ tipo: 'esc' })
  cerrarGuia()
}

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

// ---------- guía ----------
/** La cajita sigue montada un rato al cerrarse, para animar su salida mientras la pastilla se achica. */
const guiaVisible = ref(guiaMontada(modo.value, undefined, false).visible)
let guiaTimer: ReturnType<typeof setTimeout> | undefined

watch(modo, (m, prev) => {
  clearTimeout(guiaTimer)
  const r = guiaMontada(m, prev, guiaVisible.value)
  guiaVisible.value = r.visible
  if (r.quitarEn !== null) {
    guiaTimer = setTimeout(() => {
      if (modo.value === 'cerrado') guiaVisible.value = false
    }, r.quitarEn)
  }
})

// ---------- notas ----------
/** La captura sigue montada mientras la pastilla se cierra; la clave la renueva en cada apertura. */
const capturaVisible = ref(false)
const capturaClave = ref(0)
const confirmacion = ref<{ texto: string; sinConexion: boolean } | null>(null)
const CIERRE_CAPTURA_MS = 700
/** Tras guardar, el renglón nuevo entra en la lista y el notch se cierra este tiempo después. */
const CIERRE_GUARDADA_MS = 700
let capturaTimer: ReturnType<typeof setTimeout> | undefined
let confirmacionTimer: ReturnType<typeof setTimeout> | undefined
let guardadaTimer: ReturnType<typeof setTimeout> | undefined
let guardadaPendiente: { tipo: 'recordatorio' | 'apunte'; sinConexion: boolean } | null = null

watch(modo, (m) => {
  clearTimeout(capturaTimer)
  if (m !== 'notas' && guardadaPendiente) confirmarGuardada()
  if (m === 'notas') {
    capturaClave.value++
    capturaVisible.value = true
  } else if (m !== 'cerrado') {
    capturaVisible.value = false
  } else if (capturaVisible.value) {
    capturaTimer = setTimeout(() => {
      if (modo.value === 'cerrado') capturaVisible.value = false
    }, CIERRE_CAPTURA_MS)
  }
})

function onNotaGuardada(r: { tipo: 'recordatorio' | 'apunte'; sinConexion: boolean }) {
  clearTimeout(guardadaTimer)
  guardadaPendiente = r
  guardadaTimer = setTimeout(() => {
    confirmarGuardada()
    cerrarNotas()
  }, CIERRE_GUARDADA_MS)
}

/** Muestra "Guardada · …" (o el aviso sin conexión). Si el modo cambia antes del cierre, sale en el acto. */
function confirmarGuardada() {
  const r = guardadaPendiente
  if (!r) return
  guardadaPendiente = null
  clearTimeout(guardadaTimer)
  clearTimeout(confirmacionTimer)
  confirmacion.value = r.sinConexion
    ? { texto: t('notch.app.sinConexionGuardo'), sinConexion: true }
    : { texto: r.tipo === 'recordatorio' ? t('notch.app.guardadaParaHacer') : t('notch.app.guardadaApunte'), sinConexion: false }
  confirmacionTimer = setTimeout(() => (confirmacion.value = null), r.sinConexion ? 4000 : 2600)
  latirMarca()
}

/** El notch se cerró tras guardar: la marca late una vez. */
function latirMarca() {
  if (isSoft()) return
  run(() => {
    if (!marca.value) return
    gsap.killTweensOf(marca.value)
    gsap.fromTo(
      marca.value,
      { scale: 1 },
      { scale: 1.12, duration: 0.14, yoyo: true, repeat: 1, delay: 0.45, ease: 'power2.out', clearProps: 'transform' },
    )
  })
}

/** Manda lo que quedó en la cola sin conexión: al quedar listo y cada vez que vuelve la conexión. */
function vaciarNotasPendientes() {
  if (auth.value !== 'ready') return
  void vaciarCola(crearNota)
}

watch(
  auth,
  (a) => {
    if (a === 'ready') vaciarNotasPendientes()
  },
  { immediate: true },
)

watch(enVivo, (vivo, antes) => {
  if (vivo && antes === false) vaciarNotasPendientes()
})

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

/** Tocar el aviso o la captura de notas devuelve el foco a la ventana (en Windows, para poder escribir). */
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

onMounted(() => {
  document.documentElement.classList.add('notch')
  setPuente(crearPuente())
  avisarIdioma(idioma.value)
  detenerRegistro = iniciarRegistroNotch()
  iniciarEscuchaNotas()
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
  window.addEventListener('blur', onBlur)
})

onBeforeUnmount(() => {
  if (giro !== null) clearTimeout(giro)
  detenerRegistro()
  detenerContador()
  clearTimeout(capturaTimer)
  clearTimeout(guiaTimer)
  clearTimeout(blurTimer)
  clearTimeout(guardadaTimer)
  clearTimeout(confirmacionTimer)
  document.documentElement.classList.remove('notch')
  window.removeEventListener('keydown', onEsc)
  window.removeEventListener('blur', onBlur)
})

watch(modo, (m) => {
  aplicarFoco({ tipo: 'modo_cambio', modo: m })
})

watch(idioma, (i) => avisarIdioma(i))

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
    :foco="foco"
    :brillo="brilloPill"
    :pendientes="pendientes"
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
      <span ref="marca" class="mark-wrap">
        <LogoPanal
          v-if="auth === 'checking'"
          :size="30"
          :loader="true"
          :intro="false"
        />
        <LogoPanal
          v-else-if="auth === 'login' || auth === 'forbidden' || auth === 'offline'"
          :size="30"
          :live="false"
          :intro="false"
        />
        <LogoPanal
          v-else
          :size="30"
          :cells="celdas"
          :live="enVivo"
          :intro="false"
        />
      </span>
      <span
        v-if="confirmacion && auth !== 'login'"
        class="lbl lbl-nota"
        :class="{ 'sin-conexion': confirmacion.sinConexion }"
        role="status"
      >{{ confirmacion.texto }}</span>
      <span v-else-if="auth === 'login'" class="lbl">{{ t('notch.app.entraPin') }}</span>
      <span v-else-if="auth === 'forbidden' || auth === 'offline'" class="lbl">{{ t('notch.app.sinConexion') }}</span>
      <span
        v-else-if="etiquetaAviso"
        class="lbl lbl-aviso"
        :class="`k-${avisoActual!.kind}`"
      >
        <span class="k-dot" aria-hidden="true" />{{ etiquetaAviso }}
      </span>
      <span v-else ref="lbl" class="lbl">
        <template v-if="!partes.length">{{ t('notch.resumen.tranquilo') }}</template>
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
      <NotchNotas v-else-if="capturaVisible" :key="capturaClave" :anotar="false" @pointerdown="onAvisoPointerDown">
        <NotchCaptura @guardada="onNotaGuardada" @cerrar="cerrarNotas" />
      </NotchNotas>
      <NotchReunion v-else-if="auth === 'ready' && modo === 'reunion'" @pointerdown="onAvisoPointerDown" />
      <NotchGuia
        v-else-if="auth === 'ready' && guiaVisible"
        :saliendo="modo !== 'guia'"
        @pointerdown="onAvisoPointerDown"
        @cerrar="onCerrarGuia"
      />
      <NotchPanel
        v-else-if="auth === 'ready'"
        :grupos="grupos"
        :now="now"
        :reunion-disponible="pcNudoActivo"
        @abrir-sesion="abrirSesion"
        @abrir-colmena="abrirColmena"
        @abrir-reunion="onAbrirReunion"
      />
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
  width: 30px;
  height: 30px;
  flex: none;
  display: block;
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
.lbl-nota {
  color: var(--text);
  font-weight: 600;
}
.lbl-nota.sin-conexion {
  color: var(--miel);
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
