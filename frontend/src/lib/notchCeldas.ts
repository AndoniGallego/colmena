import type { Agent, Board, Paso } from '../api/types'
import { hueDe } from './hue'
import { estadoDeFila } from './estadoVisual'
import type { TeTocaItem, TeTocaMotivo } from './teToca'
import { t as tr } from '../i18n'
import { tituloTarjeta } from './cardTitle'
import { resolverMadres } from './arbolHijas'

export type EstadoCelda = 'te-toca' | 'trabajando' | 'termino' | 'tranquila' | 'vacia'
export type EstadoSesion = Exclude<EstadoCelda, 'vacia'>
export const CELDAS = 6

export interface SesionNotch {
  pane_id: string
  session_id: string
  titulo: string
  donde: string
  /** Etiqueta del workspace. */
  workspace: string
  /** Etiqueta de la pestaña. */
  pestana: string
  /** session_id de la sesión que la lanzó; null si no tiene o la madre no tiene sesión. */
  madre: string | null
  estado: EstadoSesion
  motivo: TeTocaMotivo | null
  /** Tarjetas ```opciones que dejó la sesión al final; 0 si no hay. */
  preguntas: number
  desdeMs: number | null
  linea: string
  /** Lo último que hace la sesión; null en tableros viejos. */
  paso: Paso | null
  /** Lo que dejó hecho en el cierre (```estado); '' si no lo escribió. */
  hizo: string
  subagentes: number
  last_activity: string | null
  hue: number
  /** La sesión parece trabada o en loop (`traba` del tablero). */
  traba: boolean
  /** Modo de permisos que informa Claude (solo lectura en el notch). */
  modo?: string
}

export interface SesionesInput {
  board: Board | null
  items: TeTocaItem[]
  enviadas?: ReadonlySet<string>
}

const tabLabel = (label: string, i: number) => (label && !/^\d+$/.test(label) ? label : tr('notch.donde.tab', { n: label || i + 1 }))

export function activityMs(iso: string | null | undefined): number {
  if (!iso) return 0
  const t = Date.parse(iso)
  return Number.isNaN(t) ? 0 : t
}

function excluido(ag: Agent, board: Board): boolean {
  if (!ag.session_id) return true
  if (board.self_pane_id && ag.pane_id === board.self_pane_id) return true
  return false
}

function estadoDe(
  ag: Agent,
  item: TeTocaItem | undefined,
  enviadas: ReadonlySet<string> | undefined,
): EstadoSesion {
  const sid = ag.session_id!
  if (item?.motivo === 'pedido') return 'te-toca'
  if (
    item &&
    (item.motivo === 'permiso' || item.motivo === 'pregunta') &&
    !enviadas?.has(sid)
  ) {
    return 'te-toca'
  }
  if (estadoDeFila(ag) === 'trabajando' || enviadas?.has(sid)) return 'trabajando'
  if (item?.motivo === 'terminada') return 'termino'
  return 'tranquila'
}

/** «workspace · pestaña»; solo el workspace si la pestaña se llama como el título (pestaña renombrada). */
export function lugarDe(s: Pick<SesionNotch, 'workspace' | 'pestana' | 'titulo'>): string {
  // Lo que ya dice el título no se repite arriba: la pestaña renombrada, o un workspace que se llama igual.
  return [s.workspace, s.pestana].filter((p) => p && p !== s.titulo).join(' · ')
}

export function sesionesNotch(i: SesionesInput): SesionNotch[] {
  const { board, items, enviadas } = i
  if (!board) return []
  const porSid = new Map(items.map((it) => [it.sid, it]))
  const out: SesionNotch[] = []
  const todos = board.workspaces.flatMap((w) => w.tabs.flatMap((t) => t.agents))
  const madreDePane = resolverMadres(todos)
  const sidDePane = new Map<string, string>()
  for (const a of todos) if (a.session_id && !sidDePane.has(a.pane_id)) sidDePane.set(a.pane_id, a.session_id)
  for (const ws of board.workspaces) {
    const wsLabel = ws.label || tr('notch.donde.workspace', { n: ws.number })
    const hue = hueDe(wsLabel)
    ws.tabs.forEach((tab, ti) => {
      const pestana = tabLabel(tab.label, ti)
      const donde = `${wsLabel} · ${pestana}`
      for (const ag of tab.agents) {
        if (excluido(ag, board)) continue
        const item = porSid.get(ag.session_id!)
        const estado = estadoDe(ag, item, enviadas)
        out.push({
          pane_id: ag.pane_id,
          session_id: ag.session_id!,
          // El mismo título que la fila del Board: el nombre propio de la pestaña, si no el de la sesión.
          titulo: tituloTarjeta(ag.title, ag.doing, tab.label),
          donde: item?.nombre ?? donde,
          workspace: wsLabel,
          pestana,
          madre: sidDePane.get(madreDePane.get(ag.pane_id) ?? '') ?? null,
          estado,
          motivo: item?.motivo ?? null,
          preguntas: ag.preguntas ?? 0,
          desdeMs: estado === 'te-toca' && item ? item.desdeMs : null,
          linea: ag.doing || ag.title,
          paso: ag.paso ?? null,
          hizo: ag.estado?.hizo ?? '',
          subagentes: ag.subagentes_trabajando ?? 0,
          last_activity: ag.last_activity,
          hue: item?.hue ?? hue,
          traba: Boolean(ag.traba),
          ...(ag.modo ? { modo: ag.modo } : {}),
        })
      }
    })
  }
  return out
}

export type Asignacion = readonly (string | null)[]

export function cmpTeToca(a: SesionNotch, b: SesionNotch): number {
  return (a.desdeMs ?? 0) - (b.desdeMs ?? 0)
}

export function cmpActividadDesc(a: SesionNotch, b: SesionNotch): number {
  return activityMs(b.last_activity) - activityMs(a.last_activity)
}

export function elegirSesiones(s: SesionNotch[], n = CELDAS): SesionNotch[] {
  const teToca = s.filter((x) => x.estado === 'te-toca').sort(cmpTeToca)
  const trabajando = s.filter((x) => x.estado === 'trabajando').sort(cmpActividadDesc)
  const resto = s
    .filter((x) => x.estado !== 'te-toca' && x.estado !== 'trabajando')
    .sort(cmpActividadDesc)
  return [...teToca, ...trabajando, ...resto].slice(0, n)
}

export function asignarCeldas(prev: Asignacion, s: SesionNotch[], n = CELDAS): (string | null)[] {
  const chosen = elegirSesiones(s, n)
  const chosenPanes = new Set(chosen.map((x) => x.pane_id))
  const base: (string | null)[] =
    prev.length === 0 ? Array.from({ length: n }, () => null) : [...prev]
  while (base.length < n) base.push(null)
  const result = base.slice(0, n)

  for (let i = 0; i < n; i++) {
    const p = result[i]
    if (p && !chosenPanes.has(p)) result[i] = null
  }

  const placed = new Set(result.filter(Boolean) as string[])
  const free: number[] = []
  for (let i = 0; i < n; i++) if (!result[i]) free.push(i)

  for (const ses of chosen) {
    if (placed.has(ses.pane_id)) continue
    const slot = free.shift()
    if (slot === undefined) break
    result[slot] = ses.pane_id
    placed.add(ses.pane_id)
  }

  return result
}

export interface Resumen {
  teToca: number
  trabajando: number
  termino: number
}

export const RETENER_RESUMEN_MS = 4500

/** true si el cambio es "una sesión dejó de trabajar" sin que aparezca nada que pida atención: conviene esperar el aviso. */
export function debeRetenerResumen(prev: Resumen, next: Resumen): boolean {
  if (next.trabajando >= prev.trabajando) return false
  if (next.teToca > prev.teToca) return false
  if (next.trabajando === prev.trabajando && next.teToca === prev.teToca && next.termino === prev.termino) return false
  return true
}

export function resumenNotch(s: SesionNotch[]): Resumen {
  let teToca = 0
  let trabajando = 0
  let termino = 0
  for (const x of s) {
    if (x.estado === 'te-toca') teToca++
    else if (x.estado === 'trabajando') trabajando++
    else if (x.estado === 'termino') termino++
  }
  return { teToca, trabajando, termino }
}

export function partesResumen(r: Resumen): { texto: string; alerta: boolean }[] {
  const out: { texto: string; alerta: boolean }[] = []
  if (r.teToca) {
    out.push({ texto: tr('notch.resumen.teToca', { n: r.teToca }, r.teToca), alerta: true })
  }
  if (r.trabajando) {
    out.push({ texto: tr('notch.resumen.trabajando', { n: r.trabajando }), alerta: false })
  }
  if (r.termino) {
    out.push({
      texto: tr('notch.resumen.termino', { n: r.termino }, r.termino),
      alerta: false,
    })
  }
  return out
}

export function textoResumen(r: Resumen): string {
  const partes = partesResumen(r)
  if (!partes.length) return tr('notch.resumen.tranquilo')
  return partes.map((p) => p.texto).join(' · ')
}

const LARGO_OPCION_APILADA = 18

export function opcionesApiladas(labels: string[]): boolean {
  if (labels.length > 2) return true
  return labels.some((l) => l.length > LARGO_OPCION_APILADA)
}

/** Si conviene animar el fundido de la línea de resumen en la cara del notch. */
export function debeFundirTextoResumen(prev: string, next: string, soft: boolean): boolean {
  if (soft || prev === next) return false
  if (prev === '') return false
  return true
}

export function celdasQueTerminan(prev: readonly EstadoCelda[], next: readonly EstadoCelda[]): number[] {
  const out: number[] = []
  const n = Math.min(prev.length, next.length, CELDAS)
  for (let i = 0; i < n; i++) {
    if (prev[i] !== 'termino' && next[i] === 'termino') out.push(i)
  }
  return out
}
