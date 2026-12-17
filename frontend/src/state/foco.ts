import { t as tr } from '../i18n'
import { reactive } from 'vue'
import { httpPushApi, type EstadoFoco, type PushApi } from '../api/pushApi'
import { mensajeError } from '../lib/errores'

type FocoApi = Pick<PushApi, 'foco' | 'ponerFoco' | 'resumenVisto'>

/** Modo foco: lo de bloquear sigue sonando; los «terminó» se guardan para un resumen al salir. */
export const foco = reactive({
  activo: false,
  hasta: null as number | null,
  retenidos: 0,
  loaded: false,
  busy: false,
  error: '',
  /** Lo que terminó mientras estabas en foco: se muestra una vez al salir. */
  resumen: null as { n: number; nombres: string[] } | null,
})

let api: FocoApi = httpPushApi
export function setFocoApi(a: FocoApi): void {
  api = a
}

function aplicar(e: EstadoFoco): void {
  foco.activo = e.activo
  foco.hasta = e.hasta
  foco.retenidos = e.retenidos
  foco.loaded = true
  // El servidor es la fuente: si ya no lo tiene (otro dispositivo lo vio, o se volvió a entrar), se limpia.
  foco.resumen = e.resumen && e.resumen.n > 0 ? e.resumen : null
}

export async function cargarFoco(): Promise<void> {
  try {
    aplicar(await api.foco())
  } catch {
    /* sin servidor: queda lo último que se supo */
  }
}

/** Lo pedido mientras otro guardado estaba en curso (p. ej. la hora editada por partes): sale al terminar. */
let pendiente: { activo: boolean; hasta?: string } | null = null

async function poner(activo: boolean, hasta?: string): Promise<void> {
  if (foco.busy) {
    pendiente = { activo, hasta }
    return
  }
  const antes = { activo: foco.activo, hasta: foco.hasta }
  foco.busy = true
  foco.error = ''
  foco.activo = activo
  try {
    const e = await api.ponerFoco(activo, hasta, hasta ? -new Date().getTimezoneOffset() : undefined)
    aplicar(e)
  } catch (e) {
    foco.activo = antes.activo
    foco.hasta = antes.hasta
    foco.error = mensajeError(e, tr('compartido.foco.guardar'))
  } finally {
    foco.busy = false
  }
  if (pendiente) {
    const sig = pendiente
    pendiente = null
    await poner(sig.activo, sig.hasta)
  }
}

export async function descartarResumenFoco(): Promise<void> {
  foco.resumen = null
  try {
    await api.resumenVisto()
  } catch {
    /* sin servidor: vuelve a aparecer en la próxima carga */
  }
}

/** `hasta`: HH:MM local en que sale solo y manda el resumen; sin hora, hasta que lo apagues. */
export const entrarEnFoco = (hasta?: string) => poner(true, hasta)
export const salirDelFoco = () => poner(false)
export const alternarFoco = () => (foco.activo ? salirDelFoco() : entrarEnFoco())

export function textoResumenFoco(r: { n: number; nombres: string[] } | null): string {
  if (!r || r.n <= 0) return ''
  return tr('compartido.foco.resumen', { n: r.n, nombres: r.nombres.join(', ') })
}

/** HH:MM de una marca epoch en segundos, en la hora local. */
export function horaFoco(hasta: number | null): string {
  if (!hasta) return ''
  const d = new Date(hasta * 1000)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
