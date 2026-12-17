import { t as tr } from '../i18n'
import type { Agent, Board, PedidoPermiso, PedidoPestana } from '../api/types'
import type { Entrada } from './buscadorTipos'
import { clip } from './formato'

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

const ETIQUETAS_PEDIDO = ['cerrar', 'cursor', 'tarea', 'mensaje', 'programada', 'mr_sesion']
const etiquetaPedido = (accion: string) => tr(`compartido.comandos.pedido.${ETIQUETAS_PEDIDO.includes(accion) ? accion : 'abrir'}`)

/** Último tramo de la ruta: lo que se le muestra a una persona en vez de la ruta entera. */
const carpetaDe = (ruta: string) => ruta.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || ruta

const nombrePedido = (p: PedidoPestana) =>
  p.nombre?.trim() || p.tarjeta?.trim() || p.cierre?.label?.trim() || p.terminal?.titulo?.trim() || carpetaDe(p.carpeta)

export function pendientesDe(ctx: ContextoPendientes): Entrada[] {
  const todos = agentes(ctx.board)
  const out: Entrada[] = []
  const conPedidoPermiso = (a: Agent) => ctx.permisos.some((p) => (a.session_id && p.session_id === a.session_id) || p.pane_id === a.pane_id)

  for (const { agent, ws } of todos) {
    if (agent.status === 'blocked') {
      // Bloqueada espera un permiso, no una respuesta; si ya está como pedido de permiso, va abajo una sola vez.
      if (conPedidoPermiso(agent)) continue
      out.push({
        id: `pen:bloq:${agent.session_id ?? agent.pane_id}`,
        grupo: 'pendiente',
        titulo: tr('compartido.comandos.revisarPermiso', { herramienta: agent.title || agent.doing || tr('compartido.buscador.sesion') }),
        sub: tr('compartido.comandos.permisoWs', { ws }),
        icono: 'warn',
        claves: `${tr('compartido.comandos.clavesPermiso')} ${agent.pending}`,
        destino: irA(agent),
        tono: 'blocked',
      })
      continue
    }
    if (!agent.asks_user) {
      if (!agent.termino) continue
      out.push({
        id: `pen:fin:${agent.session_id ?? agent.pane_id}`,
        grupo: 'pendiente',
        titulo: tr('compartido.comandos.verTermino', { que: agent.title || agent.doing || tr('compartido.buscador.sesion') }),
        sub: tr('compartido.comandos.terminoWs', { ws }),
        icono: 'check',
        claves: `${agent.estado?.hizo ?? ''} ${agent.pending}`.trim(),
        destino: irA(agent),
        tono: 'done',
      })
      continue
    }
    const n = agent.preguntas ?? 0
    out.push({
      id: `pen:preg:${agent.session_id ?? agent.pane_id}`,
      grupo: 'pendiente',
      titulo: tr('compartido.comandos.responder', { que: agent.title || agent.doing || tr('compartido.buscador.sesion') }),
      sub: n > 0 ? tr('compartido.comandos.preguntasWs', { n: tr('compartido.comandos.preguntas', n), ws }) : tr('compartido.comandos.preguntaWs', { ws }),
      icono: 'ask',
      claves: `${tr('compartido.comandos.clavesPregunta')} ${agent.pending}`,
      destino: irA(agent),
      tono: 'blocked',
    })
  }

  for (const p of ctx.permisos) {
    const dueño = todos.find(({ agent }) => agent.session_id === p.session_id || agent.pane_id === p.pane_id)?.agent
    out.push({
      id: `pen:perm:${p.id}`,
      grupo: 'pendiente',
      titulo: tr('compartido.comandos.revisarPermiso', { herramienta: p.herramienta }),
      sub: tr('compartido.comandos.permisoSub', { sesion: dueño?.title || tr('compartido.comandos.sesionMin') }),
      icono: 'warn',
      claves: tr('compartido.comandos.clavesPermiso'),
      destino: p.session_id ? { t: 'sesion', id: p.session_id } : { t: 'pane', id: p.pane_id },
      tono: 'blocked',
    })
  }

  for (const p of ctx.pedidos) {
    out.push({
      id: `pen:ped:${p.id}`,
      grupo: 'pendiente',
      titulo: tr('compartido.comandos.revisarPedido', { nombre: clip(nombrePedido(p), 60) }),
      sub: tr('compartido.comandos.pedidoSub', { que: etiquetaPedido(p.accion ?? ''), de: p.accion === 'mr_sesion' ? 'Colmena' : tr('compartido.comandos.deSesion') }),
      icono: 'bell',
      claves: tr('compartido.comandos.clavesPedido'),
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
      titulo: tr('compartido.comandos.nueva.titulo'),
      sub: tr('compartido.comandos.nueva.sub'),
      icono: 'terminal',
      claves: tr('compartido.comandos.nueva.claves'),
      destino: { t: 'accion', a: 'nueva-pestana' },
    },
  ]
  if (ctx.sesionAbierta) {
    out.push({
      id: 'cmd:despertar',
      grupo: 'accion',
      titulo: tr('compartido.comandos.despertar.titulo'),
      sub: tr('compartido.comandos.despertar.sub', { titulo: ctx.sesionAbierta.titulo }),
      icono: 'clock',
      claves: tr('compartido.comandos.despertar.claves'),
      destino: { t: 'accion', a: 'despertar' },
    })
    if (ctx.sesionAbierta.cerrable !== false) {
      out.push({
        id: 'cmd:cerrar-sesion',
        grupo: 'accion',
        titulo: tr('compartido.comandos.cerrar.titulo'),
        sub: tr('compartido.comandos.cerrar.sub', { titulo: ctx.sesionAbierta.titulo }),
        icono: 'warn',
        claves: tr('compartido.comandos.cerrar.claves'),
        destino: { t: 'accion', a: 'cerrar-sesion' },
      })
    }
  }
  return out
}
