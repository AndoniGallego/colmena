import { describe, expect, it } from 'vitest'
import { itemsCentro, type EntradaCentro } from './centroActividad'

const NOW = 1_800_000_000_000

function base(): EntradaCentro {
  return { teToca: [], pedidosPestana: [], trabas: [], mrs: [], despertadores: [], now: NOW }
}

const tt = (motivo: 'permiso' | 'pedido' | 'pregunta' | 'terminada', sid: string, desdeMs = NOW - 60_000) => ({
  sid, pane: `p-${sid}`, nombre: `Sesión ${sid}`, motivo, desdeMs, vencido: false, hue: 0,
})

describe('itemsCentro', () => {
  it('ordena lo que necesita a Ando por urgencia y lo informativo va debajo', () => {
    const e = base()
    e.teToca = [tt('terminada', 'd'), tt('pregunta', 'c'), tt('permiso', 'a')]
    e.pedidosPestana = [{ id: 'ped1', ts: (NOW - 30_000) / 1000, vence: NOW / 1000 + 600, origen: { session_id: 'b' }, nombre: 'Abrir algo' }]
    e.trabas = [{ sid: 't', pane: 'p-t', nombre: 'Trabada', detalle: 'repite el error', desdeMs: NOW - 5_000 }]
    e.mrs = [
      { ref: '1:1', titulo: 'feat', repo_corto: 'repo', iid: 1, necesita: [{ texto: 'Falló el pipeline' }], actualizadoMs: NOW - 1000 },
      { ref: '1:2', titulo: 'fix', repo_corto: 'repo', iid: 2, necesita: [], actualizadoMs: NOW - 2000 },
    ]
    e.despertadores = [{ id: 'z1', texto: 'mirá el deploy', estado: 'pendiente', vence: NOW / 1000 + 600, destino: { pane_id: 'p-x', nombre: 'X' } }]
    const out = itemsCentro(e)
    expect(out.map((i) => i.tipo)).toEqual(['permiso', 'pedido', 'pregunta', 'trabada', 'mr', 'despertador', 'terminada', 'mrCamino'])
    expect(out.filter((i) => i.nivel === 'necesita')).toHaveLength(6)
    expect(out.find((i) => i.tipo === 'pedido')?.pedidoId).toBe('ped1')
    expect(out.find((i) => i.tipo === 'mr')?.detalle).toBe('Falló el pipeline')
  })

  it('el pedido de pestaña no se repite como «pedido» de la sesión', () => {
    const e = base()
    e.teToca = [tt('pedido', 'b')]
    e.pedidosPestana = [{ id: 'ped1', ts: NOW / 1000, vence: NOW / 1000 + 60, origen: { session_id: 'b' } }]
    expect(itemsCentro(e).map((i) => i.tipo)).toEqual(['pedido'])
  })

  it('pedidos vencidos y despertadores lejanos o muertos no aparecen', () => {
    const e = base()
    e.pedidosPestana = [{ id: 'v', ts: 1, vence: NOW / 1000 - 1, origen: { session_id: 'b' } }]
    e.despertadores = [
      { id: 'lejos', texto: '', estado: 'pendiente', vence: NOW / 1000 + 5 * 3600, destino: { pane_id: 'p', nombre: 'X' } },
      { id: 'hecho', texto: '', estado: 'entregado', vence: NOW / 1000 + 60, destino: { pane_id: 'p', nombre: 'X' } },
      { id: 'evento', texto: '', estado: 'pendiente', vence: null, destino: { pane_id: 'p', nombre: 'X' } },
    ]
    expect(itemsCentro(e)).toEqual([])
  })

  it('una sesión trabada que ya pide algo no sale dos veces', () => {
    const e = base()
    e.teToca = [tt('permiso', 'a')]
    e.trabas = [{ sid: 'a', pane: 'p-a', nombre: 'A', detalle: '', desdeMs: NOW }]
    expect(itemsCentro(e).map((i) => i.tipo)).toEqual(['permiso'])
  })

  it('dentro del mismo tipo, lo más viejo primero; despertadores por cuándo vencen; info lo más nuevo primero', () => {
    const e = base()
    e.teToca = [tt('pregunta', 'nueva', NOW - 1000), tt('pregunta', 'vieja', NOW - 9000), tt('terminada', 't1', NOW - 9000), tt('terminada', 't2', NOW - 1000)]
    e.despertadores = [
      { id: 'tarde', texto: '', estado: 'pendiente', vence: NOW / 1000 + 900, destino: { pane_id: 'p', nombre: 'X' } },
      { id: 'pronto', texto: '', estado: 'pendiente', vence: NOW / 1000 + 60, destino: { pane_id: 'p', nombre: 'X' } },
    ]
    expect(itemsCentro(e).map((i) => i.id)).toEqual(['pregunta:vieja', 'pregunta:nueva', 'despertador:pronto', 'despertador:tarde', 'terminada:t2', 'terminada:t1'])
  })
})

describe('trabasDelTablero', () => {
  it('saca las sesiones trabadas con su nombre corto y desde cuándo', async () => {
    const { trabasDelTablero } = await import('./centroActividad')
    const board = {
      workspaces: [{ label: 'PS9', number: 1, tabs: [{ label: 'Entorno', agents: [
        { pane_id: 'p1', session_id: 's1', traba: { tipo: 'loop', desde: 1_800_000_000, detalle: 'repite el error' } },
        { pane_id: 'p2', session_id: 's2' },
        { pane_id: 'p3', session_id: null, traba: { tipo: 'loop', desde: 1, detalle: '' } },
      ] }] }],
    }
    expect(trabasDelTablero(board as never)).toEqual([{ sid: 's1', pane: 'p1', nombre: 'PS9 · Entorno', detalle: 'repite el error', desdeMs: 1_800_000_000_000 }])
    expect(trabasDelTablero(null)).toEqual([])
  })

  it('el nombre sin etiquetas sale de i18n: Espacio / Pestaña, o Workspace / Tab en inglés', async () => {
    const { trabasDelTablero } = await import('./centroActividad')
    const { i18n } = await import('../i18n')
    const board = { workspaces: [{ label: '', number: 3, tabs: [{ label: '2', agents: [{ pane_id: 'p1', session_id: 's1', traba: { tipo: 'loop', desde: 1, detalle: '' } }] }] }] }
    expect(trabasDelTablero(board as never)[0]!.nombre).toBe('Espacio 3 · Pestaña 2')
    i18n.global.locale.value = 'en'
    try {
      expect(trabasDelTablero(board as never)[0]!.nombre).toBe('Workspace 3 · Tab 2')
    } finally {
      i18n.global.locale.value = 'es'
    }
  })
})
