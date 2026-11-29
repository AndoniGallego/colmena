import type { Agent, Board, PedidoPermiso, PedidoPestana } from '../api/types'
import type { Entrada } from './buscadorTipos'
import { clip, plural } from './formato'

/**
 * Ctrl+K lleva a los pendientes y abre hojas de confirmación; nunca aprueba ni manda nada:
 * aprobar sigue siendo el botón de la tarjeta (con su PIN o su hold).
 */
export interface ContextoPendientes {
  board: Board | null
  permisos: PedidoPermiso[]
  pedidos: PedidoPestana[]
}

export interface ContextoComandos {
  sesionAbierta: { id: string; titulo: string; paneId: string; cerrable?: boolean } | null
}

const agentes = (board: Board | null): { agent: Agent; ws: string }[] =>
  (board?.workspaces ?? []).flatMap((ws) => ws.tabs.flatMap((t) => t.agents.map((agent) => ({ agent, ws: ws.label }))))

const irA = (a: Agent) => (a.session_id ? ({ t: 'sesion', id: a.session_id } as const) : ({ t: 'pane', id: a.pane_id } as const))

const ETIQUETA_PEDIDO: Record<string, string> = {
  cerrar: 'Cerrar',
  cursor: 'Trabajador Cursor',
  tarea: 'Tarea',
  mensaje: 'Mensaje',
  programada: 'Mensaje programado',
  mr_error: 'Pipeline con error',
}

export function pendientesDe(ctx: ContextoPendientes): Entrada[] {
  const todos = agentes(ctx.board)
  const out: Entrada[] = []

  for (const { agent, ws } of todos) {
    if (!agent.asks_user || agent.pendiente) continue
    const n = agent.preguntas ?? 0
    out.push({
      id: `pen:preg:${agent.session_id ?? agent.pane_id}`,
      grupo: 'pendiente',
      titulo: `Responder: ${agent.title || agent.doing || 'Sesión'}`,
      sub: n > 0 ? `${plural(n, 'pregunta', 'preguntas')} · ${ws}` : `Pregunta · ${ws}`,
      icono: 'ask',
      claves: `pregunta responder ${agent.pending}`,
      destino: irA(agent),
      tono: 'blocked',
    })
  }

  for (const p of ctx.permisos) {
    const dueño = todos.find(({ agent }) => agent.session_id === p.session_id || agent.pane_id === p.pane_id)?.agent
    out.push({
      id: `pen:perm:${p.id}`,
      grupo: 'pendiente',
      titulo: `Revisar permiso: ${p.herramienta}`,
      sub: `Permiso · ${dueño?.title || 'sesión'}`,
      icono: 'warn',
      claves: 'permiso aprobar autorizar',
      destino: p.session_id ? { t: 'sesion', id: p.session_id } : { t: 'pane', id: p.pane_id },
      tono: 'blocked',
    })
  }

  for (const p of ctx.pedidos) {
    out.push({
      id: `pen:ped:${p.id}`,
      grupo: 'pendiente',
      titulo: `Revisar pedido: ${clip(p.nombre || p.tarjeta || p.carpeta, 60)}`,
      sub: `${ETIQUETA_PEDIDO[p.accion ?? ''] ?? 'Abrir pestañas'} · pedido de una sesión`,
      icono: 'bell',
      claves: 'pedido pestaña aprobar',
      destino: { t: 'pedido', id: p.id },
    })
  }
  return out
}

export function comandosDe(ctx: ContextoComandos): Entrada[] {
  const out: Entrada[] = [
    {
      id: 'cmd:nueva-pestana',
      grupo: 'accion',
      titulo: 'Nueva pestaña',
      sub: 'Abrir una terminal o una sesión nueva',
      icono: 'terminal',
      claves: 'nueva terminal pestaña sesión abrir crear',
      destino: { t: 'accion', a: 'nueva-pestana' },
    },
  ]
  if (ctx.sesionAbierta) {
    out.push({
      id: 'cmd:despertar',
      grupo: 'accion',
      titulo: 'Despertar esta sesión',
      sub: `Programar un aviso · ${ctx.sesionAbierta.titulo}`,
      icono: 'clock',
      claves: 'despertador programar recordar alarma',
      destino: { t: 'accion', a: 'despertar' },
    })
    if (ctx.sesionAbierta.cerrable !== false) {
      out.push({
        id: 'cmd:cerrar-sesion',
        grupo: 'accion',
        titulo: 'Cerrar esta sesión',
        sub: `Pide confirmación · ${ctx.sesionAbierta.titulo}`,
        icono: 'warn',
        claves: 'cerrar sesión pestaña terminar',
        destino: { t: 'accion', a: 'cerrar-sesion' },
      })
    }
  }
  return out
}
