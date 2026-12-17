import { PEDIDO_PESTANA_ID_RE } from '../api/normalize'
import { t } from '../i18n'
import { nombreObreraDe } from './ias'
import type { Board, PedidoPestana, PedidoPestanaCierre, PedidoResuelto, VistaCierrePedido } from '../api/types'

export const PEDIDO_ID_RE = PEDIDO_PESTANA_ID_RE

export function pedidoIdDesdeBusqueda(search: string): string | null {
  const id = new URLSearchParams(search).get('pedido')
  return id && PEDIDO_ID_RE.test(id) ? id : null
}

/** Quita `pedido` de la URL conservando pathname y el resto de parámetros. */
export function limpiarPedidoEnUrl(pathAndSearch: string): string {
  const u = new URL(pathAndSearch, 'http://local')
  u.searchParams.delete('pedido')
  const q = u.searchParams.toString()
  return u.pathname + (q ? `?${q}` : '')
}

export function textoVencePedidoPestana(venceS: number, ahoraS: number): string {
  const restante = Math.ceil((venceS - ahoraS) / 60)
  if (restante <= 0) return t('compartido.pedidos.vencio')
  return t('compartido.pedidos.vence', restante)
}

/** Los últimos 2 minutos antes de vencer: el "vence" se pone ámbar. */
export const VENCE_URGENTE_S = 120

export function venceUrgente(venceS: number, ahoraS: number): boolean {
  const restante = venceS - ahoraS
  return restante > 0 && restante <= VENCE_URGENTE_S
}

export function mensajeErrorAbrirPedidoPestana(status: number): string {
  if (status === 404) return t('compartido.pedidos.error.noDisponible')
  if (status === 409) return t('compartido.pedidos.error.yaDecidido')
  if (status === 429) return t('compartido.pedidos.error.tope')
  return t('compartido.pedidos.error.noAbrir')
}

export function nombreSesionPedidoPestana(p: { origen: { nombre: string }; nombre?: string }): string {
  return p.nombre?.trim() || p.origen.nombre.trim() || t('compartido.pedidos.unaSesion')
}

export function recortarCarpeta(carpeta: string, max = 48): string {
  const t = carpeta.trim()
  if (t.length <= max) return t
  return `…${t.slice(-max + 1)}`
}

/** Un mensaje que no entra en 4 líneas lleva "Ver todo". */
export function mensajeLargo(texto: string | undefined, lineas = 4, chars = 240): boolean {
  const t = (texto ?? '').trim()
  return t.split('\n').length > lineas || t.length > chars
}

/** Si el pedido va a pegar un mensaje escrito por otra sesión en alguna sesión nueva de Claude. */
export function hayMensajeParaClaude(p: {
  mensaje: string
  pestanas?: { tipo: 'claude' | 'terminal'; mensaje?: string }[]
}): boolean {
  if (p.pestanas?.length) return p.pestanas.some((t) => t.tipo === 'claude' && !!t.mensaje?.trim())
  return !!p.mensaje.trim()
}

function accionMcp(p: PedidoPestana): 'mensaje' | 'programada' | 'tarea' | null {
  return p.accion === 'mensaje' || p.accion === 'programada' || p.accion === 'tarea' ? p.accion : null
}

/** Una tarea sin ticket es una sesión en una copia aparte del repo. */
export function esCopiaAparte(p: PedidoPestana): boolean {
  return p.accion === 'tarea' && !p.tarea?.ticket
}

/** Un pedido de una IA que el front no conoce se muestra, pero no se lanza. */
export function pedidoNoLanzable(p: PedidoPestana): boolean {
  return p.accion === 'cursor' && !!p.cursor?.iaDesconocida
}

export function tituloPedidoPestana(p: PedidoPestana): string {
  if (esCopiaAparte(p)) return t('compartido.pedidos.titulo.copia')
  const mcp = accionMcp(p)
  if (mcp) return t(`compartido.pedidos.titulo.${mcp}`)
  if (p.accion === 'mr_sesion') return t('compartido.pedidos.titulo.mrSesion')
  if (p.accion === 'cursor') return nombreObreraDe(p.cursor?.ia, p.cursor?.iaDesconocida)
  if (p.accion === 'cerrar') {
    if (!p.cierre) return t('compartido.pedidos.titulo.cerrarTerminal')
    return t(`compartido.pedidos.titulo.cerrar.${p.cierre.objetivo}`)
  }
  if (p.tarjeta?.trim()) return t('compartido.pedidos.titulo.abrirTarjeta')
  return (p.pestanas?.length ?? 0) > 1 ? t('compartido.pedidos.titulo.abrirPestanas') : t('compartido.pedidos.titulo.abrirPestana')
}

export function botonPedidoPestana(p: PedidoPestana, vista?: VistaCierrePedido): string {
  const mcp = accionMcp(p)
  if (mcp) return t(`compartido.pedidos.boton.${mcp}`)
  if (p.accion === 'mr_sesion') return t('compartido.pedidos.boton.mrSesion')
  if (p.accion === 'cerrar') return p.cierre && vista?.trabajando ? t('compartido.pedidos.boton.cerrarIgual') : t('compartido.pedidos.boton.cerrar')
  return p.accion === 'cursor' ? t('compartido.pedidos.boton.lanzar') : t('compartido.pedidos.boton.abrir')
}

/** El espacio del objetivo. El id interno (w2:t1) no se muestra: va solo en el `title` del nombre. */
export function dondeCierre(c: Pick<PedidoPestanaCierre, 'workspace_label' | 'target_id'>): string {
  return c.workspace_label?.trim() ?? ''
}

export function ariaAceptarPedidoPestana(p: PedidoPestana, vista?: VistaCierrePedido): string {
  if (p.accion === 'cerrar' && p.cierre) {
    return t(`compartido.pedidos.aria.${vista?.trabajando ? 'cerrarIgual' : 'cerrar'}.${p.cierre.objetivo}`)
  }
  if (p.accion === 'cerrar') return t('compartido.pedidos.aria.cerrarTerminal')
  if (esCopiaAparte(p)) return t('compartido.pedidos.aria.copia')
  const mcp = accionMcp(p)
  if (mcp) return t(`compartido.pedidos.aria.${mcp}`)
  if (p.accion === 'mr_sesion') return t('compartido.pedidos.aria.mrSesion')
  if (p.accion === 'cursor') return t('compartido.pedidos.aria.cursor', { obrera: nombreObreraDe(p.cursor?.ia, p.cursor?.iaDesconocida) })
  return (p.pestanas?.length ?? 0) > 0 ? t('compartido.pedidos.titulo.abrirPestanas') : t('compartido.pedidos.titulo.abrirPestana')
}

export function ariaRechazarPedidoPestana(p: PedidoPestana): string {
  if (esCopiaAparte(p)) return t('compartido.pedidos.noAria.copia')
  const mcp = accionMcp(p)
  if (mcp) return t(`compartido.pedidos.noAria.${mcp}`)
  if (p.accion === 'cerrar') return t('compartido.pedidos.noAria.cerrar')
  return p.accion === 'cursor' ? t('compartido.pedidos.noAria.cursor') : t('compartido.pedidos.noAria.abrir')
}

export function textoTrabajando(estados: string[]): string {
  if (estados.includes('working')) return t('compartido.pedidos.trabajando.working')
  if (estados.includes('blocked')) return t('compartido.pedidos.trabajando.blocked')
  if (estados.includes('fondo')) return t('compartido.pedidos.trabajando.fondo')
  return t('compartido.pedidos.trabajando.unknown')
}

export function conteoCierre(c: PedidoPestanaCierre): string {
  const partes: string[] = []
  if (c.sesiones > 0) partes.push(t('compartido.pedidos.conteo.sesiones', c.sesiones))
  if (c.terminales > 0) partes.push(t('compartido.pedidos.conteo.terminales', c.terminales))
  return partes.length ? partes.join(' · ') : t('compartido.pedidos.conteo.vacia')
}

/** Una línea para el notch. */
export function detallePedidoPestana(p: PedidoPestana): string {
  if (p.cierre) return p.cierre.objetivo === 'sesion' ? p.cierre.label : `${p.cierre.label} · ${conteoCierre(p.cierre)}`
  if (p.accion === 'cerrar') return p.terminal?.titulo || p.terminal?.proceso || t('terminales.terminal')
  if (p.accion === 'cursor') return p.nombre ?? ''
  if (p.accion === 'mr_sesion' && p.mr_sesion) return `${p.mr_sesion.repo_corto} · ${p.mr_sesion.rama}`
  return p.tarjeta?.trim() || recortarCarpeta(p.carpeta, 40)
}

/** Margen para que la sesión recién lanzada aparezca en el tablero antes de darla por cerrada. */
export const GRACIA_ARRANQUE_S = 60

/** Cuánto se ve una «Rechazada» antes de irse sola: lo justo para confirmar el toque. */
export const RECHAZADA_VISIBLE_S = 8

/** Una «Lanzada ✓» queda mientras su sesión o terminal siga en el tablero; una «Rechazada», unos segundos. */
export function resueltoSigueVivo(r: PedidoResuelto, board: Board | null | undefined, ahoraS: number): boolean {
  if (r.estado === 'rechazada') return ahoraS - r.ts < RECHAZADA_VISIBLE_S
  if (r.estado !== 'lanzada' || !r.pane_id || !board) return true
  if (ahoraS - r.ts < GRACIA_ARRANQUE_S) return true
  for (const ws of board.workspaces)
    for (const tab of ws.tabs)
      if (tab.agents.some((a) => a.pane_id === r.pane_id) || tab.terminales?.some((x) => x.pane_id === r.pane_id)) return true
  return false
}
