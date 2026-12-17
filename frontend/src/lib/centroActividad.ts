import type { TeTocaItem } from './teToca'
import { t as tr } from '../i18n'

/** Centro de actividad: todo lo que necesita a Ando en una sola lista, ordenada por urgencia, y lo informativo debajo. */
export type TipoCentro = 'permiso' | 'pedido' | 'pregunta' | 'trabada' | 'mr' | 'despertador' | 'terminada' | 'mrCamino'
export type NivelCentro = 'necesita' | 'info'

export interface ItemCentro {
  id: string
  tipo: TipoCentro
  nivel: NivelCentro
  titulo: string
  detalle: string
  /** Desde cuándo espera (ms); en despertadores, cuándo vence. */
  ms: number
  sid?: string
  pane?: string
  ref?: string
  pedidoId?: string
  despertadorId?: string
}

export interface PedidoCentro {
  id: string
  ts: number
  vence?: number
  nombre?: string
  mensaje?: string
  origen: { session_id: string; nombre?: string }
}

export interface TrabaCentro {
  sid: string
  pane: string
  nombre: string
  detalle: string
  desdeMs: number
}

export interface MrCentro {
  ref: string
  titulo: string
  repo_corto: string
  iid: number
  necesita: { texto: string }[]
  actualizadoMs: number
}

export interface DespertadorCentro {
  id: string
  texto: string
  estado: string
  vence: number | null
  destino: { pane_id: string; nombre: string }
}

export interface EntradaCentro {
  teToca: TeTocaItem[]
  pedidosPestana: PedidoCentro[]
  trabas: TrabaCentro[]
  mrs: MrCentro[]
  despertadores: DespertadorCentro[]
  now: number
}

/** Un despertador entra a la lista si suena dentro de este rato. */
export const DESPERTADOR_PROXIMO_MS = 2 * 60 * 60 * 1000
const RANGO: Record<TipoCentro, number> = { permiso: 0, pedido: 1, pregunta: 2, trabada: 3, mr: 4, despertador: 5, terminada: 6, mrCamino: 7 }
const VIVOS = new Set(['pendiente', 'por_entregar'])

export function itemsCentro(e: EntradaCentro): ItemCentro[] {
  const out: ItemCentro[] = []
  const conPedido = new Set<string>()
  for (const p of e.pedidosPestana) {
    if (p.vence !== undefined && p.vence * 1000 <= e.now) continue
    conPedido.add(p.origen.session_id)
    out.push({
      id: `pedido:${p.id}`, tipo: 'pedido', nivel: 'necesita', titulo: p.nombre || p.origen.nombre || '',
      detalle: p.mensaje || '', ms: p.ts * 1000, sid: p.origen.session_id || undefined, pedidoId: p.id,
    })
  }
  const conAlgo = new Set<string>()
  for (const it of e.teToca) {
    if (it.motivo === 'pedido' && conPedido.has(it.sid)) continue
    conAlgo.add(it.sid)
    const tipo: TipoCentro = it.motivo
    out.push({
      id: `${tipo}:${it.sid}`, tipo, nivel: tipo === 'terminada' ? 'info' : 'necesita', titulo: it.nombre,
      detalle: '', ms: it.desdeMs, sid: it.sid, pane: it.pane,
    })
  }
  for (const tr of e.trabas) {
    if (conAlgo.has(tr.sid) && e.teToca.some((x) => x.sid === tr.sid && x.motivo !== 'terminada')) continue
    out.push({ id: `trabada:${tr.sid}`, tipo: 'trabada', nivel: 'necesita', titulo: tr.nombre, detalle: tr.detalle, ms: tr.desdeMs, sid: tr.sid, pane: tr.pane })
  }
  for (const m of e.mrs) {
    const necesita = m.necesita.length > 0
    out.push({
      id: `${necesita ? 'mr' : 'mrCamino'}:${m.ref}`, tipo: necesita ? 'mr' : 'mrCamino', nivel: necesita ? 'necesita' : 'info',
      titulo: `${m.repo_corto} !${m.iid} · ${m.titulo}`, detalle: necesita ? m.necesita[0].texto : '', ms: m.actualizadoMs, ref: m.ref,
    })
  }
  for (const d of e.despertadores) {
    if (!VIVOS.has(d.estado) || d.vence === null) continue
    const vence = d.vence * 1000
    if (vence - e.now > DESPERTADOR_PROXIMO_MS) continue
    out.push({
      id: `despertador:${d.id}`, tipo: 'despertador', nivel: 'necesita', titulo: d.destino.nombre, detalle: d.texto,
      ms: vence, pane: d.destino.pane_id, despertadorId: d.id,
    })
  }
  return out.sort((a, b) => {
    const r = RANGO[a.tipo] - RANGO[b.tipo]
    if (r) return r
    // Lo informativo, lo más nuevo arriba; lo demás, lo que más espera (o lo que suena antes) arriba.
    return a.nivel === 'info' ? b.ms - a.ms : a.ms - b.ms
  })
}

interface TableroMin {
  workspaces: { label: string; number: number; tabs: { label: string; agents: { pane_id: string; session_id: string | null; traba?: { desde: number; detalle: string } }[] }[] }[]
}

/** Sesiones trabadas o en loop del tablero, con el mismo nombre corto que «Te toca» (espacio · pestaña). */
export function trabasDelTablero(board: TableroMin | null | undefined): TrabaCentro[] {
  if (!board) return []
  const out: TrabaCentro[] = []
  for (const ws of board.workspaces) {
    const wsLabel = ws.label || tr('notch.donde.workspace', { n: ws.number })
    ws.tabs.forEach((tab, i) => {
      const tabLabel = tab.label && !/^\d+$/.test(tab.label) ? tab.label : tr('notch.donde.tab', { n: tab.label || i + 1 })
      for (const ag of tab.agents) {
        if (!ag.session_id || !ag.traba) continue
        out.push({ sid: ag.session_id, pane: ag.pane_id, nombre: `${wsLabel} · ${tabLabel}`, detalle: ag.traba.detalle, desdeMs: ag.traba.desde * 1000 })
      }
    })
  }
  return out
}
