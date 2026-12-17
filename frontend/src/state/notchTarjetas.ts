import { reactive, ref } from 'vue'
import { ApiError, type BloquePregunta } from '../api/types'
import { t as tr } from '../i18n'
import { detalleApi } from '../lib/errores'
import { respuestaFormulario, type Valores } from '../lib/formulario'
import type { SesionNotch } from '../lib/notchCeldas'
import type { FormaRespuesta } from '../lib/notchRespuesta'
import { replyText } from '../lib/opciones'
import { newId } from '../lib/reply'
import { respuestaPasos, vistaDe } from '../lib/notchTarjeta'
import { responderPregunta } from './app'
import { enviadas } from './notchEstado'
import {
  activarCargado,
  elegirOpcion,
  filas,
  huellaVigente,
  leerRespuestaAparte,
  mandarTexto,
  resolverPedido,
  resolverPermiso,
} from './notchRespuesta'
import { pedidoPestanaPorId, pedidosDeSesion, pedidosPestana } from './pedidosPestana'

export type FaseTarjeta = 'cargando' | 'lista' | 'en-cola' | 'enviando' | 'enviado' | 'ya-contestada' | 'no-espera' | 'error'

export interface EstadoTarjeta {
  sid: string
  forma: FormaRespuesta
  bloques: BloquePregunta[]
  /** Lo que identifica la pregunta o el permiso dibujado: la `sig` de la pregunta de sesión o la huella del diálogo. */
  huella: string | null
  fase: FaseTarjeta
  error: string
  /** Lo escrito en "Responder…": si la sesión deja de esperar, la tarjeta no se va mientras haya algo. */
  borrador: string
  /** Id de la respuesta en vuelo: el reintento usa el mismo para que el servidor no la duplique. */
  idEnvio: string | null
}

export type RespuestaTarjeta =
  | { tipo: 'opcion'; i: number }
  | { tipo: 'texto'; texto: string }
  | { tipo: 'pasos'; elegidas: (number | string)[] }
  | { tipo: 'formulario'; valores: Valores }
  | { tipo: 'permiso'; accion: 'permitir' | 'rechazar' }
  | { tipo: 'pedido'; accion: 'aceptar' | 'rechazar' }

export const tarjetas = reactive(new Map<string, EstadoTarjeta>())
/** Las tarjetas tocadas que esperan su turno, en el orden en que se tocaron (sin la que está en vuelo). */
export const colaRespuestas = ref<string[]>([])
/** La barra lo setea para que la tarjeta de esa sesión se muestre y pulse; `n` sube en cada pedido. */
export const pulsarTarjeta = ref<{ sid: string; n: number } | null>(null)

/** Lo que se tocó, con lo que se vio al tocarlo. */
interface Pendiente {
  r: RespuestaTarjeta
  forma: FormaRespuesta
  huella: string | null
  /** Texto ya armado para la pregunta de sesión; null si va por el diálogo o un pedido. */
  texto: string | null
  avisos: (() => void)[]
}

const pendientes = new Map<string, Pendiente>()
const ultimas = new Map<string, SesionNotch>()
const vistas = new Map<string, string>()
const tokens = new Map<string, number>()
let enVuelo: string | null = null

/** Lo más que se espera una respuesta: después la tarjeta queda en error con "Reintentar" y la cola sigue. */
export const TOPE_ENVIO_MS = 20_000

type Resultado = { k: 'listo'; fase: 'enviado' | 'ya-contestada' } | { k: 'fallo'; mensaje: string } | { k: 'recargar' }

/** Número del envío vigente por sesión: el resultado de uno que ya no es el vigente se ignora. */
const envios = new Map<string, number>()
/** Desde el vencimiento: pasado este plazo, un envío que no volvió se da por perdido y "Reintentar" relee. */
export const PLAZO_PERDIDO_MS = 40_000

/** Envíos que vencieron y todavía no volvieron, por sesión: su número y cuándo vencieron. */
const colgados = new Map<string, { n: number; desde: number }>()

function nuevoEnvio(sid: string): number {
  const n = (envios.get(sid) ?? 0) + 1
  envios.set(sid, n)
  return n
}

const ESPERA = new Set<FaseTarjeta>(['en-cola', 'enviando'])
const huellaDeVista = (s: SesionNotch) => `${s.estado}\u0001${s.motivo ?? ''}\u0001${s.last_activity ?? ''}`

function nueva(sid: string): EstadoTarjeta {
  return { sid, forma: { tipo: 'cargando' }, bloques: [], huella: null, fase: 'cargando', error: '', borrador: '', idEnvio: null }
}

function avisar(p: Pendiente | undefined) {
  for (const fin of p?.avisos.splice(0) ?? []) fin()
}

function sacarDeCola(sid: string) {
  if (colaRespuestas.value.includes(sid)) colaRespuestas.value = colaRespuestas.value.filter((x) => x !== sid)
  if (enVuelo === sid) return
  const p = pendientes.get(sid)
  pendientes.delete(sid)
  avisar(p)
}

async function cargar(s: SesionNotch): Promise<void> {
  const sid = s.session_id
  const mio = (tokens.get(sid) ?? 0) + 1
  tokens.set(sid, mio)
  if (!tarjetas.has(sid)) tarjetas.set(sid, nueva(sid))
  const leida = await leerRespuestaAparte(s)
  const t = tarjetas.get(sid)
  if (tokens.get(sid) !== mio || !t) return
  if (leida.error) {
    // Lo que ya se mostraba queda: solo se avisa que no se pudo releer.
    if (!ESPERA.has(t.fase)) fallo(t, leida.error)
    return
  }
  const siguio = t.huella !== leida.huella
  t.forma = leida.forma
  t.bloques = leida.bloques
  t.huella = leida.huella
  const terminada = t.fase === 'enviado' || t.fase === 'ya-contestada'
  // En cola o en vuelo manda lo que se tocó: al salir se compara con lo dibujado entonces.
  if (ESPERA.has(t.fase)) return
  if (t.fase === 'cargando' || t.fase === 'no-espera' || (t.fase === 'error' && !pendientes.has(sid)) || siguio || (terminada && leida.huella === null)) {
    t.fase = 'lista'
    t.error = ''
    t.idEnvio = null
  }
}

function dejoDeEsperar(sid: string) {
  const t = tarjetas.get(sid)
  if (!t || t.fase === 'enviando' || t.fase === 'enviado' || t.fase === 'ya-contestada') return
  tokens.set(sid, (tokens.get(sid) ?? 0) + 1)
  sacarDeCola(sid)
  t.error = ''
  t.idEnvio = null
  if (t.borrador.trim()) {
    t.fase = 'no-espera'
    return
  }
  // No va a `enviadas`: la sesión ya no espera y, si vuelve a esperar, tiene que aparecer enseguida.
  t.fase = 'ya-contestada'
}

/**
 * Trae lo que espera la sesión sin tocar el panel ni la activa. Se llama al entrar en Te toca y cada vez que cambian
 * `estado`, `motivo` o `last_activity`, también con el panel cerrado; si no cambió nada, no pide de nuevo.
 */
export async function precargar(s: SesionNotch): Promise<void> {
  const sid = s.session_id
  ultimas.set(sid, s)
  const vista = huellaDeVista(s)
  if (vistas.get(sid) === vista) return
  vistas.set(sid, vista)
  if (s.estado !== 'te-toca') {
    dejoDeEsperar(sid)
    return
  }
  await cargar(s)
}

/** Lo que hace el panel con cada tablero nuevo: precarga las te-toca y avisa a las tarjetas cuya sesión se fue. */
export function precargarTodas(list: SesionNotch[]): void {
  const presentes = new Set(list.map((s) => s.session_id))
  for (const s of list) if (s.estado === 'te-toca' || tarjetas.has(s.session_id)) void precargar(s)
  for (const sid of [...tarjetas.keys()]) {
    if (presentes.has(sid)) continue
    vistas.delete(sid)
    dejoDeEsperar(sid)
  }
}

const deSesion = (t: EstadoTarjeta) => t.bloques.length > 0 || (t.forma.tipo === 'opciones' && t.forma.via === 'sesion')

/** El mensaje para la pregunta de sesión; null si con lo tocado no hay nada completo que mandar. */
function textoDe(t: EstadoTarjeta, r: RespuestaTarjeta): string | null {
  const vista = vistaDe(t.forma, t.bloques)
  if (r.tipo === 'texto') return r.texto.trim() || null
  if (r.tipo === 'opcion' && vista.tipo === 'opciones') {
    const label = vista.opciones[r.i]
    return label === undefined ? null : replyText(r.i + 1, label)
  }
  if (r.tipo === 'pasos' && vista.tipo === 'pasos') return respuestaPasos(vista.bloques, r.elegidas) || null
  if (r.tipo === 'formulario' && vista.tipo === 'formulario') return respuestaFormulario(vista.formulario, r.valores)
  return null
}

/** Lo tocado, armado y validado; null si no corresponde a lo que dibuja la tarjeta. */
function armar(t: EstadoTarjeta, r: RespuestaTarjeta): Pendiente | null {
  const base = { r, forma: t.forma, huella: t.huella, avisos: [] }
  if (deSesion(t)) {
    const texto = textoDe(t, r)
    return texto ? { ...base, texto } : null
  }
  const f = t.forma.tipo
  const encaja =
    (r.tipo === 'permiso' && f === 'permiso') ||
    (r.tipo === 'pedido' && f === 'pedido') ||
    ((r.tipo === 'opcion' || r.tipo === 'texto') && f === 'opciones')
  return encaja ? { ...base, texto: null } : null
}

function encolar(sid: string, t: EstadoTarjeta, p: Pendiente): Promise<void> {
  const hecho = new Promise<void>((fin) => p.avisos.push(fin))
  pendientes.set(sid, p)
  t.fase = 'en-cola'
  t.error = ''
  colaRespuestas.value = [...colaRespuestas.value, sid]
  void bombear()
  return hecho
}

/**
 * Responde desde la tarjeta. Una respuesta en vuelo a la vez: las demás quedan `en-cola` y salen en el orden en que se
 * tocaron; un segundo toque sobre una tarjeta que ya está en cola o en vuelo no hace nada.
 */
export function responder(sid: string, r: RespuestaTarjeta): Promise<void> {
  const t = tarjetas.get(sid)
  if (!t || t.fase !== 'lista') return Promise.resolve()
  const p = armar(t, r)
  if (!p) return Promise.resolve()
  t.idEnvio = newId()
  return encolar(sid, t, p)
}

/**
 * "Reintentar". La pregunta de sesión se reenvía con el mismo id (el servidor no la duplica). El diálogo, el permiso y
 * el pedido no se mandan a ciegas: con un envío anterior sin volver no se hace nada; si no, se relee y la tarjeta
 * vuelve a `lista` para elegir de nuevo. Una lectura fallida se vuelve a pedir.
 */
export function reintentar(sid: string): Promise<void> {
  const t = tarjetas.get(sid)
  if (!t || t.fase !== 'error') return Promise.resolve()
  const p = pendientes.get(sid)
  if (p && p.texto !== null) return encolar(sid, t, p)
  const colgado = colgados.get(sid)
  if (colgado && Date.now() - colgado.desde < PLAZO_PERDIDO_MS) {
    t.error = tr('notch.tarjeta.sigueEsperando')
    return Promise.resolve()
  }
  // Perdido o sin envío colgado: se relee; si el original llegó, la huella nueva lo muestra.
  colgados.delete(sid)
  pendientes.delete(sid)
  nuevoEnvio(sid)
  const s = ultimas.get(sid)
  if (!s) return Promise.resolve()
  t.fase = 'cargando'
  t.error = ''
  t.idEnvio = null
  return cargar(s)
}

/** El resultado de un envío que volvió después del tope. */
function tardio(sid: string, n: number, res: Resultado) {
  if (colgados.get(sid)?.n === n) colgados.delete(sid)
  const t = tarjetas.get(sid)
  if (envios.get(sid) !== n || !t || t.fase !== 'error') {
    console.warn('[notch] respuesta que llegó tarde, ignorada', sid, res)
    return
  }
  if (res.k === 'listo') {
    // Nadie reintentó: lo que volvió es la verdad.
    listo(t, res.fase)
    pendientes.delete(sid)
    return
  }
  console.warn('[notch] respuesta que llegó tarde', sid, res)
  // Sin reenvío posible (diálogo, permiso, pedido): "Reintentar" relee.
  if (pendientes.get(sid)?.texto === null) pendientes.delete(sid)
}

async function bombear(): Promise<void> {
  if (enVuelo) return
  for (let sid = colaRespuestas.value[0]; sid !== undefined; sid = colaRespuestas.value[0]) {
    colaRespuestas.value = colaRespuestas.value.slice(1)
    const t = tarjetas.get(sid)
    const p = pendientes.get(sid)
    if (!t || !p) continue
    enVuelo = sid
    t.fase = 'enviando'
    const n = nuevoEnvio(sid)
    // Un envío viejo que quedó colgado deja de contar: el que vale es este.
    colgados.delete(sid)
    const intento = mandar(sid, p).catch((e): Resultado => ({ k: 'fallo', mensaje: detalleApi(e) }))
    let reloj: ReturnType<typeof setTimeout> | undefined
    const vence = new Promise<'vencio'>((r) => {
      reloj = setTimeout(() => r('vencio'), TOPE_ENVIO_MS)
    })
    try {
      const res = await Promise.race([intento, vence])
      if (envios.get(sid) !== n) continue
      if (res === 'vencio') {
        fallo(t, tr('notch.tarjeta.sinRespuesta'))
        colgados.set(sid, { n, desde: Date.now() })
        void intento.then((tarde) => tardio(sid, n, tarde))
      } else await aplicar(sid, t, res)
    } finally {
      clearTimeout(reloj)
      enVuelo = null
      // La que falló guarda lo tocado para "Reintentar"; las demás terminaron.
      if ((t.fase as FaseTarjeta) !== 'error') pendientes.delete(sid)
      avisar(p)
    }
  }
}

function fallo(t: EstadoTarjeta, mensaje: string) {
  t.fase = 'error'
  t.error = mensaje || tr('notch.tarjeta.noSeMando')
}

function listo(t: EstadoTarjeta, fase: 'enviado' | 'ya-contestada') {
  t.fase = fase
  t.error = ''
  t.idEnvio = null
  enviadas.set(t.sid, Date.now())
}

/** Lo dibujado ya no es lo vigente: se redibuja con lo nuevo y no se manda. */
async function recargarTarjeta(t: EstadoTarjeta, s: SesionNotch) {
  t.fase = 'cargando'
  t.idEnvio = null
  await cargar(s)
}

async function aplicar(sid: string, t: EstadoTarjeta, res: Resultado): Promise<void> {
  if (res.k === 'listo') listo(t, res.fase)
  else if (res.k === 'fallo') fallo(t, res.mensaje)
  else {
    const s = ultimas.get(sid)
    if (s) await recargarTarjeta(t, s)
    else fallo(t, '')
  }
}

const YA_MANDADO = /ya se mand|ya haya llegado/i

/** Manda lo tocado y dice cómo terminó, sin tocar la tarjeta: el que llama decide si el resultado sigue valiendo. */
async function mandar(sid: string, p: Pendiente): Promise<Resultado> {
  if (p.texto !== null) {
    const id = tarjetas.get(sid)?.idEnvio ?? newId()
    try {
      await responderPregunta(sid, { id, sig: p.huella ?? '', texto: p.texto })
      return { k: 'listo', fase: 'enviado' }
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 409)) throw e
      if (e.original === 'YA_CONTESTADA') return { k: 'listo', fase: 'ya-contestada' }
      if (YA_MANDADO.test(e.original)) return { k: 'listo', fase: 'enviado' }
      throw e
    }
  }
  const s = ultimas.get(sid)
  if (!s) throw new Error(`sin la sesión ${sid} para responder`)
  if (p.r.tipo === 'pedido' && p.forma.tipo === 'pedido') {
    const id = p.forma.pedidoId
    if (pedidosDeSesion(sid)[0]?.id !== id) return { k: 'recargar' }
    await resolverPedido(s, p.r.accion, id)
    const error = pedidosPestana.porId[id]?.error
    if (!pedidoPestanaPorId(id)) return { k: 'listo', fase: 'enviado' }
    return error ? { k: 'fallo', mensaje: error } : { k: 'recargar' }
  }
  // Diálogo o permiso: se trae lo vigente y se compara con lo que se vio al tocar.
  await activarCargado(sid, s)
  if (huellaVigente(s) !== p.huella) return { k: 'recargar' }
  // Una fila vieja (de otro envío o del toast) no se toma como el resultado de este.
  delete filas[sid]
  if (p.r.tipo === 'permiso') await resolverPermiso(s, p.r.accion)
  else if (p.r.tipo === 'opcion') await elegirOpcion(s, p.r.i)
  else if (p.r.tipo === 'texto') await mandarTexto(s, p.r.texto)
  const fila = filas[sid]
  if (fila?.fase === 'enviado') return { k: 'listo', fase: 'enviado' }
  if (fila?.fase === 'error') return { k: 'fallo', mensaje: fila.mensaje ?? '' }
  return { k: 'recargar' }
}

/** La tarjeta terminó su salida animada: se borra. */
export function soltar(sid: string): void {
  sacarDeCola(sid)
  nuevoEnvio(sid)
  colgados.delete(sid)
  tarjetas.delete(sid)
  ultimas.delete(sid)
  vistas.delete(sid)
  tokens.set(sid, (tokens.get(sid) ?? 0) + 1)
}

/** "Mandarlo como mensaje": devuelve lo escrito y suelta la tarjeta. */
export function mandarComoMensaje(sid: string): string {
  const texto = tarjetas.get(sid)?.borrador ?? ''
  soltar(sid)
  return texto
}
