import { watch } from 'vue'
import type { Aviso } from '../api/types'
import type { AvisoNotch } from '../lib/notchAvisos'
import type { SesionNotch } from '../lib/notchCeldas'
import { escucharDato } from '../lib/notchPuente'
import {
  accionAResolver,
  claveToast,
  clavesAQuitar,
  debeEscalar,
  ESCALAR_MS,
  KINDS_TOAST,
  leerAccionToast,
  pedidoAbribleDesdeToast,
  PRECARGA_MS,
  recordarLeidos,
  toastDesde,
  type AccionToast,
  type MostradoToast,
} from '../lib/toastAvisos'
import { avisosLeidosEvent, marcarAvisosDe, pedidoPestanaEvent } from './app'
import { abrirColmena, abrirSesion } from './notch'
import { alAvisosNuevos } from './notchAvisos'
import { puente, sesiones } from './notchEstado'
import {
  activa,
  activar,
  activarCargado,
  elegirOpcion,
  filas,
  huellaVigente,
  leerRespuestaAparte,
  mandarTexto,
  resolverPermiso,
  retenerRespuestaAviso,
  type RespuestaLeida,
} from './notchRespuesta'
import { abrirPedidoPestana, pedidoPestanaPendiente, pedidoPestanaPorId, rechazarPedidoPestana } from './pedidosPestana'

/**
 * Avisos de Windows: un aviso del notch que nadie atiende en 20 s sale como toast, uno por sesión.
 * El notch decide todo: cuándo mostrarlo, cuándo quitarlo y si un clic todavía vale.
 */

type Pendiente = { escalar: ReturnType<typeof setTimeout>; precarga?: ReturnType<typeof setTimeout>; lectura?: Promise<RespuestaLeida> }

const pendientes = new Map<string, Pendiente>()
const mostrados = new Map<string, MostradoToast>()
const pedidoDe = new Map<string, string>()
const leidos = new Set<string>()
let iniciado = false

export function _resetToastAvisos(): void {
  for (const p of pendientes.values()) {
    clearTimeout(p.escalar)
    clearTimeout(p.precarga)
  }
  pendientes.clear()
  mostrados.clear()
  pedidoDe.clear()
  leidos.clear()
}

const sesionDe = (sid: string) => (sid ? sesiones.value.find((s) => s.session_id === sid) : undefined)
const teToca = (sid: string) => sesionDe(sid)?.estado === 'te-toca'

function cancelar(clave: string): void {
  const p = pendientes.get(clave)
  if (!p) return
  clearTimeout(p.escalar)
  clearTimeout(p.precarga)
  pendientes.delete(clave)
}

function quitar(clave: string): void {
  cancelar(clave)
  const estaba = mostrados.delete(clave)
  pedidoDe.delete(clave)
  if (estaba) puente().toastQuitar?.(clave)
}

function resuelto(a: AvisoNotch): boolean {
  return a.kind === 'pestana' ? !pedidoPestanaPendiente(a.pedido) : !teToca(a.session_id)
}

/** Unos segundos antes de escalar se lee aparte la pregunta o el permiso, para que el toast traiga sus botones. */
function precargar(a: AvisoNotch): void {
  const s = sesionDe(a.session_id)
  const p = pendientes.get(claveToast(a))
  if (!s || s.estado !== 'te-toca' || !p) return
  p.lectura = leerRespuestaAparte(s)
}

async function escalar(a: AvisoNotch, tag: string, llegada: number): Promise<void> {
  const clave = claveToast(a)
  const lectura = pendientes.get(clave)?.lectura
  pendientes.delete(clave)
  // Si está escribiendo en esa misma sesión, no se lo interrumpe: se vuelve a mirar en otros 20 s.
  const escribiendo = retenerRespuestaAviso.value && activa.value === a.session_id
  if (escribiendo) {
    pendientes.set(clave, { escalar: setTimeout(() => void escalar(a, tag, llegada), ESCALAR_MS) })
    return
  }
  const vale = () => debeEscalar(a, { resuelto: resuelto(a), leido: !!tag && leidos.has(tag), edadMs: Date.now() - llegada })
  if (!vale()) return
  const s = sesionDe(a.session_id)
  const leida = a.kind === 'pestana' || !s ? null : await (lectura ?? leerRespuestaAparte(s))
  // Mientras se leía pudo resolverse o llegar otro aviso de la misma sesión.
  if (pendientes.has(clave) || !vale()) return
  const pedido = a.pedido ? pedidoPestanaPorId(a.pedido) : undefined
  puente().toastMostrar?.(
    toastDesde(a, { forma: leida?.forma ?? null, huella: leida?.huella ?? null, pedidoAbrible: pedidoAbribleDesdeToast(pedido) }),
  )
  mostrados.set(clave, { avisoId: a.id, tag, kind: a.kind })
  if (a.pedido) pedidoDe.set(clave, a.pedido)
  else pedidoDe.delete(clave)
}

function programar(nuevos: AvisoNotch[], items: Aviso[]): void {
  for (const a of nuevos) {
    if (!KINDS_TOAST.has(a.kind)) continue
    const clave = claveToast(a)
    if (!clave) continue
    cancelar(clave)
    const tag = items.find((x) => x.id === a.id)?.tag ?? ''
    const llegada = Date.now()
    const p: Pendiente = { escalar: setTimeout(() => void escalar(a, tag, llegada), ESCALAR_MS) }
    if (a.kind !== 'pestana') p.precarga = setTimeout(() => precargar(a), ESCALAR_MS - PRECARGA_MS)
    pendientes.set(clave, p)
  }
}

function revisar(): void {
  const teTocaAhora = new Set(sesiones.value.filter((s) => s.estado === 'te-toca').map((s) => s.session_id))
  const claves = clavesAQuitar(mostrados, {
    teToca: teTocaAhora,
    leidos,
    pedidoPendiente: (c) => pedidoPestanaPendiente(pedidoDe.get(c)),
  })
  for (const c of claves) quitar(c)
}

async function marcarLeido(sid: string | undefined): Promise<void> {
  if (!sid) return
  try {
    await marcarAvisosDe({ session_id: sid })
  } catch {
    // el contador se corrige en el próximo refresco
  }
}

function abrir(sid: string | null): void {
  if (sid) abrirSesion(sid)
  else abrirColmena()
}

/** Contesta en la sesión con el panel apuntando a ella y después lo devuelve a donde estaba. Dice si llegó. */
async function contestar(s: SesionNotch, ref: string | undefined, fn: () => Promise<void>): Promise<boolean> {
  const sid = s.session_id
  const antes = activa.value
  await activarCargado(sid, s)
  try {
    if (huellaVigente(s) !== ref) return false
    await fn()
    return filas[sid]?.fase === 'enviado'
  } finally {
    if (antes && antes !== sid) activar(antes)
    else if (!antes) activa.value = null
  }
}

export async function alAccionToast(acc: AccionToast): Promise<void> {
  const sid = acc.sid ?? ''
  const s = sesionDe(sid)
  const pideSesion = acc.accion !== 'abrir' && acc.accion !== 'aceptar' && acc.accion !== 'rechazar'
  const leida = s && pideSesion ? await leerRespuestaAparte(s) : null
  const r = accionAResolver(acc, {
    sesion: s,
    forma: leida?.forma ?? null,
    huella: leida?.huella ?? null,
    pedidoPendiente: pedidoPestanaPendiente(acc.pedido),
  })
  const clave = sid || acc.pedido || ''
  let ok = false
  if (r.tipo === 'abrir') {
    abrir(r.sid)
    return
  }
  if (r.tipo === 'pedido') {
    if (r.accion === 'aceptar' && !pedidoAbribleDesdeToast(pedidoPestanaPorId(r.pedidoId))) {
      abrir(sid || null)
      return
    }
    if (r.accion === 'aceptar') await abrirPedidoPestana(r.pedidoId)
    else await rechazarPedidoPestana(r.pedidoId)
    ok = !pedidoPestanaPendiente(r.pedidoId)
  } else if (s) {
    // Si está escribiendo en otra sesión del notch, no se le mueve el panel: se abre en Colmena.
    if (retenerRespuestaAviso.value && activa.value !== sid) {
      abrir(sid)
      return
    }
    ok = await contestar(s, acc.ref, async () => {
      if (r.tipo === 'permiso') await resolverPermiso(s, 'permitir')
      else if (r.tipo === 'opcion') await elegirOpcion(s, r.i)
      else await mandarTexto(s, r.texto)
    })
  }
  // Si no llegó (409, red, cambió), el toast y el aviso quedan y se abre la sesión para contestarla ahí.
  if (!ok) {
    abrir(sid || null)
    return
  }
  if (clave) quitar(clave)
  void marcarLeido(acc.sid)
}

/** Un clic que la app le pasa al notch: se acusa enseguida (si no, la app abre la sesión a los 3 s) y se resuelve. */
export function recibirAccionToast(raw: unknown): void {
  const acc = leerAccionToast(raw)
  if (!acc) return
  puente().toastAcuse?.()
  void alAccionToast(acc)
}

export function iniciarToastAvisos(): void {
  // Un notch recién cargado no sabe qué toasts mostró antes: se borran para que ninguno quede colgado.
  for (const c of [...pendientes.keys()]) cancelar(c)
  mostrados.clear()
  pedidoDe.clear()
  puente().toastLimpiar?.()
  if (iniciado) return
  iniciado = true
  alAvisosNuevos(programar)
  watch(sesiones, revisar)
  watch(pedidoPestanaEvent, revisar)
  watch(avisosLeidosEvent, (e) => {
    if (!e) return
    recordarLeidos(leidos, e.tags)
    revisar()
  })
  void escucharDato('toast-accion', recibirAccionToast)
}
