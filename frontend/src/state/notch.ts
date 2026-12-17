import { computed, ref, watch } from 'vue'
import { resumenNotch } from '../lib/notchCeldas'
import { emitir, escuchar, escucharDato } from '../lib/notchPuente'
import { avisoAppActualizada } from '../lib/avisoApp'
import { boardState, confirmarBuenDia, diarioEvent } from './app'
import { agentesTeToca, teTocaItems } from '../lib/teToca'
import { ayerAbierto, buenDia, enviadas, modo, puente, sesiones } from './notchEstado'
import { pedidosAbiertos } from './permisos'
import { pedidosPestana } from './pedidosPestana'

// Estado hoja del notch: lo leen los módulos que notch.ts carga bajo demanda (avisos, respuesta).
export { ayerAbierto, buenDia, enviadas, iniciarContadorBandeja, modo, puente, sesiones, setPuente } from './notchEstado'

/** Cuánto queda "Buen día" en la cabecera antes de volver al resumen. */
export const BUEN_DIA_MS = 4000

/** Sube cada vez que hay que llevar el cursor a la barra de escribir (atajo Escribir). */
export const enfocarBarra = ref(0)

export const resumen = computed(() => resumenNotch(sesiones.value))
export const enVivo = computed(() => boardState.value.connection === 'live')

export function alternarPanel() {
  if (modo.value === 'reunion') {
    cerrarReunion()
    return
  }
  if (modo.value === 'aviso') {
    void import('./notchAvisos').then(({ limpiarColaAvisoVisible }) => limpiarColaAvisoVisible())
  }
  modo.value = modo.value === 'panel' ? 'cerrado' : 'panel'
}

/** Atajo Escribir de la app de Windows: panel abierto con el cursor en la barra; si ya está abierto, solo enfoca. */
export function abrirBarra() {
  if (modo.value === 'reunion') cerrarReunion()
  else if (modo.value === 'aviso') {
    void import('./notchAvisos').then(({ limpiarColaAvisoVisible }) => limpiarColaAvisoVisible())
  }
  if (modo.value !== 'panel') modo.value = 'panel'
  enfocarBarra.value++
}

export function cerrarPanel() {
  if (modo.value === 'panel') modo.value = 'cerrado'
}

/** Engancha los eventos de la app de Windows (barra, actualización); al quedar escuchando avisa `notch-listo`. */
export function iniciarEscuchaNotas() {
  // La app avisa tras actualizarse sola; el texto viene de afuera: se limpia antes de mostrarlo.
  const actualizada = escucharDato('app-actualizada', (p) => {
    const aviso = avisoAppActualizada(p)
    if (aviso) void import('./notchAvisos').then((m) => m.mostrarAvisoApp(aviso)).catch((e) => console.warn('[avisos] no se pudo cargar', e))
  })
  // `notch-listo` va último: la app puede tener un aviso guardado (p. ej. "se actualizó") esperando que alguien lo escuche.
  void Promise.all([
    escuchar('barra-abrir', abrirBarra),
    actualizada,
  ]).then(
    ([barra, aviso]) => {
      if (barra && aviso) emitir('notch-listo')
    },
  )
}

/** Panel de la reunión (solo en la app de Windows). */
export function abrirReunion() {
  modo.value = 'reunion'
}

export function cerrarReunion() {
  if (modo.value === 'reunion') modo.value = 'cerrado'
}

export function abrirSesion(sessionId: string) {
  puente().abrirColmena(sessionId)
  if (modo.value === 'panel') cerrarPanel()
}

export function abrirColmena() {
  puente().abrirColmena(null)
  if (modo.value === 'panel') cerrarPanel()
}

export function abrirBiblioteca(item: string) {
  puente().abrirBiblioteca(item)
  if (modo.value === 'panel') cerrarPanel()
}

export const ENVIO_TTL_MS = 60_000

function itemsTeToca() {
  const board = boardState.value.board
  return teTocaItems({
    agentes: agentesTeToca(board),
    pedidos: pedidosAbiertos,
    pedidosPestana: pedidosPestana.items,
    now: Date.now(),
  })
}

watch(sesiones, (list) => {
  void import('./notchRespuesta').then(({ activa, activar }) => {
    if (!boardState.value.board) return
    const now = Date.now()
    const items = itemsTeToca()
    for (const [sid, ts] of [...enviadas]) {
      if (now - ts >= ENVIO_TTL_MS) {
        enviadas.delete(sid)
        continue
      }
      const it = items.find((x) => x.sid === sid)
      if (!it || (it.motivo !== 'permiso' && it.motivo !== 'pregunta')) enviadas.delete(sid)
    }

    const teToca = list.filter((s) => s.estado === 'te-toca')
    const activaOk = activa.value && teToca.some((s) => s.session_id === activa.value)
    if (!activaOk) {
      const next = teToca[0]
      if (next) activar(next.session_id, next)
      else activa.value = null
    }
  })
})

// Cada te-toca tiene su tarjeta precargada, con el panel abierto o cerrado: abrir no espera a la red.
watch(sesiones, (list) => {
  void import('./notchTarjetas')
    .then(({ precargarTodas }) => precargarTodas(list))
    .catch((e) => console.warn('[notch] no se pudieron precargar las tarjetas', e))
})

const vistoActiva = ref<{ sid: string; estado: string; motivo: string | null; last: string | null } | null>(null)

watch(sesiones, (list) => {
  void import('./notchRespuesta').then(({ activa, recargar }) => {
    const sid = activa.value
    if (!sid) {
      vistoActiva.value = null
      return
    }
    const s = list.find((x) => x.session_id === sid)
    if (!s) return
    const snap = { sid, estado: s.estado, motivo: s.motivo, last: s.last_activity }
    const prev = vistoActiva.value
    vistoActiva.value = snap
    if (prev?.sid === sid && (prev.estado !== snap.estado || prev.motivo !== snap.motivo || prev.last !== snap.last)) {
      recargar(sid, s)
    }
  })
})

let buenDiaPendiente = false
let buenDiaTimer: ReturnType<typeof setTimeout> | undefined

/** Lo muestra en la cabecera, despliega Ayer y le avisa al servidor que ya se vio (si no, lo vuelve a ofrecer). */
function mostrarBuenDia() {
  buenDiaPendiente = false
  ayerAbierto.value = true
  buenDia.value = true
  clearTimeout(buenDiaTimer)
  buenDiaTimer = setTimeout(() => (buenDia.value = false), BUEN_DIA_MS)
  confirmarBuenDia().catch((e) => console.warn('[notch] no pude confirmar el Buen día; el servidor lo vuelve a ofrecer', e))
}

/**
 * El "Buen día": el panel se abre solo, sin tomar el foco (cambiar de modo no lo toca). Con el panel ya abierto se
 * muestra ahí; con otro modo a la vista (reunión, guía, aviso) espera a que el notch vuelva a cerrado.
 */
function alBuenDia() {
  // Con el panel abierto Ando ya lo está viendo: se muestra en el lugar, sin cambiar de modo ni tocar el foco.
  if (modo.value === 'panel') return mostrarBuenDia()
  if (modo.value !== 'cerrado') {
    buenDiaPendiente = true
    return
  }
  mostrarBuenDia()
  modo.value = 'panel'
}

watch(diarioEvent, (e) => {
  if (e?.abrir) alBuenDia()
})

watch(modo, (m) => {
  if (m === 'cerrado') {
    ayerAbierto.value = false
    if (buenDiaPendiente) alBuenDia()
  } else if (m === 'panel' && buenDiaPendiente) {
    // Lo abrió Ando antes de que el notch volviera a cerrado: se muestra igual.
    mostrarBuenDia()
  }
})
