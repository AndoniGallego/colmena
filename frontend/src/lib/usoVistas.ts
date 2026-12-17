/** Uso de pantallas para decidir qué soltar: cuenta aperturas por vista (sin títulos ni contenido) y las manda en lote. */
export type NombreVista =
  | 'board' | 'chat' | 'mrs' | 'biblioteca' | 'ajustes' | 'kit' | 'entornos' | 'tareas' | 'cambios' | 'ctrlk'
  | 'ctrlk_accion' | 'notch' | 'dictado' | 'adjuntos' | 'despertador' | 'retomar' | 'limpieza' | 'memoria' | 'autonomia'

export type DetalleVista =
  | 'apariencia' | 'ias' | 'memoria' | 'permisos' | 'avisos' | 'atajos' | 'rendimiento' | 'mantenimiento'
  | 'sesion' | 'seccion' | 'accion' | 'terminal' | 'pane' | 'pedido' | 'biblioteca' | 'aviso' | 'panel' | 'barra'
  | 'supervisada' | 'ediciones' | 'automatica'

export interface VistaUso {
  nombre: NombreVista
  detalle?: DetalleVista
  n: number
}

const PLAZO_MS = 60_000
const REPETIDA_MS = 3000
const MAX_LOTE = 40

interface Deps {
  enviar: (vistas: VistaUso[]) => Promise<unknown>
  ahora: () => number
  programar: (fn: () => void, ms: number) => unknown
  cancelar: (id: unknown) => void
}

export function crearUsoVistas(d: Deps) {
  const cuentas = new Map<string, VistaUso>()
  const vistaHace = new Map<string, number>()
  let timer: unknown = null

  function vaciar() {
    if (timer !== null) d.cancelar(timer)
    timer = null
    const lote = [...cuentas.values()]
    cuentas.clear()
    for (let i = 0; i < lote.length; i += MAX_LOTE) {
      try {
        void Promise.resolve(d.enviar(lote.slice(i, i + MAX_LOTE))).catch(() => undefined)
      } catch {
        /* la telemetría nunca rompe la pantalla */
      }
    }
  }

  function registrar(nombre: NombreVista, detalle?: DetalleVista) {
    const clave = `${nombre}:${detalle ?? ''}`
    const t = d.ahora()
    const antes = vistaHace.get(clave)
    vistaHace.set(clave, t)
    if (antes !== undefined && t - antes < REPETIDA_MS) return
    const actual = cuentas.get(clave)
    if (actual) actual.n += 1
    else cuentas.set(clave, detalle ? { nombre, detalle, n: 1 } : { nombre, n: 1 })
    if (timer === null) timer = d.programar(vaciar, PLAZO_MS)
  }

  return { registrar, vaciar }
}
