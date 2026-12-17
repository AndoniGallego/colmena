import { t as tr } from '../i18n'
import { computed, reactive, ref, watch } from 'vue'
import { ApiError } from '../api/types'
import { httpMrsApi, REF_RE, type Mr, type MrsApi } from '../api/mrsApi'
import { estaALaVista } from '../lib/aLaVista'
import { desktop } from '../lib/viewport'
import { auth, mrsEvent } from './app'

let api: MrsApi = httpMrsApi
export const mrsApi = () => api
export const setMrsApi = (next: MrsApi) => (api = next)

/** Pestaña visible (pager móvil o capa de escritorio). */
export const mrsVisible = ref(false)
/** Pedido de abrir la bandeja en un MR (aviso, chip del tablero, link). */
export const mrsRequest = ref<{ ref: string; n: number } | null>(null)
/** Pedido de abrir el alta de un MR desde una sesión. */
export const crearRequest = ref<{ sessionId: string; n: number } | null>(null)

export type Accion = 'aprobar' | 'desaprobar' | 'reintentar' | 'reviewers' | 'draft' | 'listo' | 'pausa' | 'pedir' | 'sesion'

export const mrs = reactive({
  items: [] as Mr[],
  sesiones: {} as Record<string, string>,
  vigilar: true,
  vigilados: [] as string[],
  ajusteErr: '',
  error: '',
  disponible: true,
  habilitado: false,
  actualizado: 0,
  loaded: false,
  loading: false,
  refreshing: false,
  /** MR al que se llegó desde un aviso o un link: la bandeja lo lleva a la vista y lo marca. */
  resaltado: null as string | null,
  busy: null as Accion | null,
  /** Qué fila tiene una acción en curso. */
  busyRef: null as string | null,
  filtro: 'todos' as 'todos' | 'autor' | 'revisor',
  /** Resultado de la última acción de cada fila, dicho en la fila. */
  errFila: {} as Record<string, string>,
  okFila: {} as Record<string, string>,
})

export const mrsPin = reactive({
  open: false,
  ref: '',
  accion: 'mergear' as 'mergear' | 'cerrar',
  busy: false,
  error: null as string | null,
  lockedUntil: null as number | null,
  listo: false,
  listoTxt: '',
})

export const mrDeRef = (ref: string): Mr | null => mrs.items.find((m) => m.ref === ref) ?? null
export const mrPin = computed(() => (mrsPin.ref ? mrDeRef(mrsPin.ref) : null))
const porFiltro = (items: Mr[]) => (mrs.filtro === 'todos' ? items : items.filter((m) => m.rol === mrs.filtro))
export const visibles = computed(() => porFiltro(mrs.items.filter((m) => !m.pausado)))
/** Lo que pide algo ahora (lo calcula el vigía); el resto está en camino. */
export const necesitan = computed(() => visibles.value.filter((m) => m.necesita.length > 0))
export const enCamino = computed(() => visibles.value.filter((m) => !m.necesita.length))
export const enPausa = computed(() => porFiltro(mrs.items.filter((m) => m.pausado)))
export const cuenta = computed(() => ({
  autor: mrs.items.filter((m) => m.rol === 'autor' && !m.pausado).length,
  revisor: mrs.items.filter((m) => m.rol === 'revisor' && !m.pausado).length,
  pausa: mrs.items.filter((m) => m.pausado).length,
}))
/** Cuántos MRs tienen algo que Ando todavía no vio, sin importar el filtro: es el punto de la pestaña y de la campana. */
export const pendientesMrs = computed(() => mrs.items.filter((m) => !m.pausado && m.necesita.length > 0 && (m.sin_ver ?? 1) > 0).length)

/** Sesión abierta asociada al MR (la que lo creó o trabaja en su rama), si hay. */
export function sesionDeMr(ref: string): string | null {
  return Object.entries(mrs.sesiones).find(([, r]) => r === ref)?.[0] ?? null
}

export function mrDeSesion(sessionId: string | null | undefined): Mr | null {
  const ref = sessionId ? mrs.sesiones[sessionId] : ''
  return ref ? mrDeRef(ref) : null
}

const mensaje = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback)

const mismo = (a: Mr, b: Mr) => a.firma === b.firma && JSON.stringify(a) === JSON.stringify(b)

/** Conserva el objeto de cada MR que sigue en la lista: la bandeja no rearma las filas en cada evento. */
function mezclar(previos: Mr[], nuevos: Mr[]): Mr[] {
  const porRef = new Map(previos.map((m) => [m.ref, m]))
  return nuevos.map((n) => {
    const v = porRef.get(n.ref)
    if (!v) return n
    if (!mismo(v, n)) Object.assign(v, n)
    return v
  })
}

let seq = 0
let ultimaCarga = 0
const RECIEN = 5000
export async function cargarMrs(silencioso = false, manual = false) {
  const mine = ++seq
  if (manual) mrs.refreshing = true
  else if (!silencioso || !mrs.loaded) mrs.loading = true
  try {
    const out = manual ? await api.refrescar() : await api.listar()
    if (mine !== seq) return
    mrs.habilitado = out.habilitado !== false
    mrs.items = mrs.habilitado ? mezclar(mrs.items, out.items) : []
    mrs.sesiones = mrs.habilitado ? out.sesiones : {}
    mrs.vigilar = out.vigilar
    mrs.vigilados = out.vigilados
    mrs.error = out.error
    mrs.disponible = out.disponible
    mrs.loaded = true
    if (!mrs.habilitado) return
    mrs.actualizado = out.actualizado
    ultimaCarga = Date.now()
    if (mrs.resaltado && !mrDeRef(mrs.resaltado)) mrs.resaltado = null
    if (mrsVisible.value) void verNovedades()
  } catch (e) {
    if (mine !== seq) return
    mrs.error = mensaje(e, tr('compartido.mrs.leer'))
    if (e instanceof ApiError && e.status === 503) mrs.disponible = false
  } finally {
    if (mine === seq) {
      mrs.loading = false
      mrs.refreshing = false
    }
  }
}

const aLaVista = () => estaALaVista(typeof document === 'undefined' ? undefined : document, desktop.value)
const sinVer = (m: Mr) => !m.pausado && m.necesita.length > 0 && (m.sin_ver ?? 1) > 0

/** Con la vista abierta y a la vista, lo que piden los MRs queda visto en el servidor (solo las claves mostradas). Oculta, no marca nada. */
export async function verNovedades(): Promise<void> {
  if (!mrs.habilitado || !aLaVista()) return
  const mios = mrs.items.filter(sinVer)
  if (!mios.length) return
  const vistos: Record<string, string[]> = {}
  for (const m of mios) {
    vistos[m.ref] = m.necesita.map((n) => n.clave)
    m.sin_ver = 0
  }
  try {
    await api.vistos(vistos)
  } catch {
    /* el punto se corrige en la próxima carga */
  }
}

/** Al volver la app a primer plano con la vista abierta, se marca lo que se acumuló oculta. Sin polling. */
export async function reintentarVistos(): Promise<void> {
  if (mrsVisible.value) await verNovedades()
}
if (typeof document !== 'undefined') document.addEventListener?.('visibilitychange', () => void reintentarVistos())
if (typeof window !== 'undefined') window.addEventListener?.('focus', () => void reintentarVistos())

let alAbrir: ((ref: string) => void) | null = null
/** Lo registra avisos.ts: llegar a un MR da por leídos sus avisos. Así mrs.ts no importa a avisos.ts (ciclo). */
export function alAbrirMr(fn: (ref: string) => void) {
  alAbrir = fn
}

/** Desde un aviso, el chip del tablero o un link: abre la bandeja con la fila del MR resaltada. Si ya no está, abre sin resaltar. */
export function irAMr(ref: string) {
  if (!REF_RE.test(ref)) return
  mrsRequest.value = { ref, n: Date.now() }
  mrs.resaltado = !mrs.loaded || mrDeRef(ref) ? ref : null
  alAbrir?.(ref)
}

function limpiarFila(ref: string) {
  delete mrs.errFila[ref]
  delete mrs.okFila[ref]
}

async function accion<T>(nombre: Accion, ref: string, fn: () => Promise<T>, ok = ''): Promise<boolean> {
  if (mrs.busy) return false
  mrs.busy = nombre
  mrs.busyRef = ref
  limpiarFila(ref)
  try {
    await fn()
    if (ok) mrs.okFila[ref] = ok
    void cargarMrs(true)
    return true
  } catch (e) {
    mrs.errFila[ref] = mensaje(e, tr('compartido.mrs.gitlab'))
    return false
  } finally {
    mrs.busy = null
    mrs.busyRef = null
  }
}

export const aprobar = (ref: string, si: boolean) => accion(si ? 'aprobar' : 'desaprobar', ref, () => api.aprobar(ref, si), tr(si ? 'compartido.mrs.aprobado' : 'compartido.mrs.desaprobado'))
export const reintentar = (ref: string, pipelineId: number) =>
  accion('reintentar', ref, () => api.reintentar(ref, { pipeline_id: pipelineId }), tr('compartido.mrs.pipeline'))
export const cambiarReviewers = (ref: string, usernames: string[]) => accion('reviewers', ref, () => api.reviewers(ref, usernames), tr('compartido.mrs.reviewers'))
export const marcarDraft = (ref: string, draft: boolean) => accion(draft ? 'draft' : 'listo', ref, () => api.draft(ref, draft), tr(draft ? 'compartido.mrs.draft' : 'compartido.mrs.listoRevisar'))
export const pedirActualizacion = (ref: string) => accion('pedir', ref, () => api.pedirActualizar(ref), tr('compartido.mrs.pedido'))

/** Pide abrir una sesión en la rama del MR: Colmena le muestra el pedido a Ando para aprobarlo. */
export const abrirSesion = (ref: string) => accion('sesion', ref, () => api.abrirSesion(ref), tr('compartido.mrs.abrir'))

/** «Ya lo vi»: saca la necesidad al instante y la devuelve si el servidor no la guarda. */
export async function descartar(ref: string, clave: string): Promise<boolean> {
  const item = mrDeRef(ref)
  if (!item) return false
  const prev = item.necesita
  ++seq
  item.necesita = prev.filter((n) => n.clave !== clave)
  limpiarFila(ref)
  try {
    await api.descartar(ref, clave)
    return true
  } catch (e) {
    if (!item.necesita.some((n) => n.clave === clave)) item.necesita = prev
    mrs.errFila[ref] = mensaje(e, tr('compartido.mrs.guardar'))
    return false
  }
}

/** Ajustes de la vigilancia: optimistas, con vuelta atrás si el backend no los guarda. */
export async function ponerVigilar(activo: boolean): Promise<boolean> {
  const prev = mrs.vigilar
  ++seq
  mrs.vigilar = activo
  if (!activo) mrs.vigilados = []
  try {
    await api.vigilar(activo)
    mrs.ajusteErr = ''
    return true
  } catch (e) {
    mrs.vigilar = prev
    mrs.ajusteErr = mensaje(e, tr('compartido.mrs.ajuste'))
    return false
  }
}

export async function pausar(ref: string, si: boolean): Promise<boolean> {
  if (mrs.busy) return false
  const item = mrDeRef(ref)
  if (!item) return false
  const prev = item.pausado
  ++seq
  mrs.busy = 'pausa'
  mrs.busyRef = ref
  item.pausado = si
  try {
    await api.pausar(ref, si)
    return true
  } catch (e) {
    item.pausado = prev
    mrs.errFila[ref] = mensaje(e, tr('compartido.mrs.pausa'))
    return false
  } finally {
    mrs.busy = null
    mrs.busyRef = null
  }
}

export function pedirPin(accionPin: 'mergear' | 'cerrar', ref: string) {
  if (!mrDeRef(ref)) return
  mrsPin.ref = ref
  mrsPin.accion = accionPin
  mrsPin.error = null
  mrsPin.listo = false
  mrsPin.open = true
}

/** Mergea o cierra el MR de la hoja con el sha que se ve en la bandeja: si GitLab ya tiene otro, responde 409 y la hoja lo dice. */
export async function confirmarPin(pin: string): Promise<void> {
  const ref = mrsPin.ref
  const item = ref ? mrDeRef(ref) : null
  if (!item || mrsPin.busy) return
  mrsPin.busy = true
  mrsPin.error = null
  try {
    if (mrsPin.accion === 'mergear') await api.mergear(ref, pin, item.sha)
    else await api.cerrar(ref, pin)
    mrsPin.listoTxt = tr(mrsPin.accion === 'mergear' ? 'compartido.mrs.mergeado' : 'compartido.mrs.cerrado')
    mrsPin.listo = true
    setTimeout(() => {
      mrsPin.listo = false
      mrsPin.open = false
      mrs.items = mrs.items.filter((m) => m.ref !== ref)
      if (mrs.resaltado === ref) mrs.resaltado = null
    }, 1100)
  } catch (e) {
    if (e instanceof ApiError && e.status === 429) {
      mrsPin.lockedUntil = Date.now() + (e.retryAfter ?? 600) * 1000
      mrsPin.error = tr('compartido.pin.demasiados')
    } else if (e instanceof ApiError && e.status === 403 && e.original === 'PIN incorrecto') {
      mrsPin.error = tr('compartido.pin.incorrecto')
    } else {
      mrsPin.error = mensaje(e, tr('compartido.mrs.gitlab'))
    }
  } finally {
    mrsPin.busy = false
  }
}

export function initMrsNav() {
  const params = new URLSearchParams(location.search)
  const ref = params.get('mr')
  if (!ref) return
  params.delete('mr')
  try {
    const rest = params.toString()
    history.replaceState(history.state, '', `${location.pathname}${rest ? `?${rest}` : ''}${location.hash}`)
  } catch {
    /* sin history: el link se consume igual */
  }
  if (REF_RE.test(ref)) pendiente = ref
}

let pendiente: string | null = null

watch(auth, (a) => {
  if (a !== 'ready') return
  void cargarMrs(true)
  if (pendiente) {
    const ref = pendiente
    pendiente = null
    irAMr(ref)
  }
})

watch(mrsEvent, () => {
  if (auth.value !== 'ready') return
  void cargarMrs(true)
})

watch(mrsVisible, (on) => {
  if (!on) mrs.resaltado = null
  else void verNovedades()
  if (on && !mrs.loading && !(mrs.loaded && Date.now() - ultimaCarga < RECIEN)) void cargarMrs(mrs.loaded)
})
