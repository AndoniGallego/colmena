import { describe, expect, it } from 'vitest'
import type { Agent, Workspace } from '../api/types'
import { wsFlags } from './order'
import { armarArbol, claveMadre, descendientes, hijaTerminada, resolverMadres, resumenAyudantes } from './arbolHijas'

function ag(pane: string, extra: Partial<Agent> = {}): Agent {
  return { pane_id: pane, kind: 'claude', status: 'idle', session_id: null, ...extra } as Agent
}
function ws(id: string, tabs: { id: string; agents: Agent[]; terminales?: unknown[] }[], label = `L-${id}`): Workspace {
  return {
    id, number: Number(id.slice(1)), label, status: 'idle',
    tabs: tabs.map((t) => ({ id: t.id, label: `T-${t.id}`, agents: t.agents, terminales: t.terminales })),
  } as unknown as Workspace
}
const hija = (pane: string, sid: string, mpane: string, extra: Partial<Agent> = {}) =>
  ag(pane, { origen: { session_id: sid, pane_id: mpane }, ...extra })

function panesEntrada(w: Workspace[]): string[] {
  return w.flatMap((x) => x.tabs.flatMap((t) => t.agents.map((a) => a.pane_id))).sort()
}
function panesSalida(a: ReturnType<typeof armarArbol>): string[] {
  const primero = a.workspaces.flatMap((x) => x.tabs.flatMap((t) => t.agents))
  const hijos = primero.flatMap((m) => descendientes(a.hijasDe.get(m.pane_id) ?? []))
  return [...primero, ...hijos].map((x) => x.pane_id).sort()
}
function invariante(w: Workspace[]) {
  expect(panesSalida(armarArbol(w))).toEqual(panesEntrada(w))
}

const casos: Record<string, () => Workspace[]> = {
  sinOrigen: () => [ws('w1', [{ id: 'w1:t1', agents: [ag('w1:p1'), ag('w1:p2')] }])],
  simple: () => [
    ws('w1', [{ id: 'w1:t1', agents: [ag('w1:p1', { session_id: 's-m' })] }]),
    ws('w2', [{ id: 'w2:t1', agents: [hija('w2:p1', 's-m', 'w1:p1')] }]),
  ],
  ausente: () => [ws('w1', [{ id: 'w1:t1', agents: [hija('w1:p1', 's-x', 'w9:p9')] }])],
  duplicada: () => [
    ws('w1', [{ id: 'w1:t1', agents: [ag('w1:p1', { session_id: 's-m' }), hija('w1:p2', 's-m', 'w9:p9')] }]),
    ws('w3', [{ id: 'w3:t1', agents: [ag('w3:p1', { session_id: 's-m' }), hija('w3:p2', 's-m', 'w3:p1')] }]),
  ],
  ciclo: () => [
    ws('w1', [{ id: 'w1:t1', agents: [
      ag('w1:p1', { session_id: 'a', origen: { session_id: 'b', pane_id: 'w1:p2' } }),
      ag('w1:p2', { session_id: 'b', origen: { session_id: 'a', pane_id: 'w1:p1' } }),
      ag('w1:p3', { session_id: 'c', origen: { session_id: 'c', pane_id: 'w1:p3' } }),
    ] }]),
  ],
  nieta: () => [
    ws('w1', [{ id: 'w1:t1', agents: [ag('w1:p1', { session_id: 's-m' })] }]),
    ws('w2', [{ id: 'w2:t1', agents: [hija('w2:p1', 's-m', 'w1:p1', { session_id: 's-h' })] }]),
    ws('w3', [{ id: 'w3:t1', agents: [hija('w3:p1', 's-h', 'w2:p1')] }]),
  ],
  conTerminal: () => [
    ws('w1', [{ id: 'w1:t1', agents: [ag('w1:p1', { session_id: 's-m' })] }]),
    ws('w2', [{ id: 'w2:t1', agents: [hija('w2:p1', 's-m', 'w1:p1')], terminales: [{}] }]),
  ],
}

describe('armarArbol', () => {
  it('sin origen, el tablero queda igual', () => {
    const w = casos.sinOrigen()
    const a = armarArbol(w)
    expect(a.workspaces[0].tabs[0].agents).toEqual(w[0].tabs[0].agents)
    expect(a.workspaces[0].tabs[0].agents[0]).toBe(w[0].tabs[0].agents[0])
    expect(a.hijasDe.size).toBe(0)
    expect(a.workspaces[0].ayudantes).toBeUndefined()
  })

  it('la hija sale de su espacio y cuelga de la madre', () => {
    const a = armarArbol(casos.simple())
    expect(a.workspaces.map((w) => w.id)).toEqual(['w1'])
    const n = a.hijasDe.get('w1:p1')![0]
    expect(n.agent.pane_id).toBe('w2:p1')
    expect(n.tabId).toBe('w2:t1')
    expect(n.wsLabel).toBe('L-w2')
    expect(n.wsNumber).toBe(2)
    expect(a.workspaces[0].ayudantes!.map((x) => x.pane_id)).toEqual(['w2:p1'])
  })

  it('madre ausente: la hija se ve como hoy', () => {
    const a = armarArbol(casos.ausente())
    expect(a.hijasDe.size).toBe(0)
    expect(a.workspaces[0].tabs[0].agents.map((x) => x.pane_id)).toEqual(['w1:p1'])
  })

  it('madre duplicada gana la que coincide en pane, si no la primera', () => {
    const a = armarArbol(casos.duplicada())
    expect(a.hijasDe.get('w3:p1')!.map((n) => n.agent.pane_id)).toEqual(['w3:p2'])
    expect(a.hijasDe.get('w1:p1')!.map((n) => n.agent.pane_id)).toEqual(['w1:p2'])
  })

  it('con session_id guardado, el pane_id no resuelve solo', () => {
    const w = [ws('w1', [{ id: 'w1:t1', agents: [ag('w1:p1', { session_id: 's-otra' }), hija('w1:p2', 's-m', 'w1:p1')] }])]
    const a = armarArbol(w)
    expect(a.hijasDe.size).toBe(0)
    expect(resolverMadres(w[0].tabs[0].agents).size).toBe(0)
  })

  it('sin session_id resuelve por pane', () => {
    const w = [ws('w1', [{ id: 'w1:t1', agents: [ag('w1:p1'), ag('w1:p2', { origen: { pane_id: 'w1:p1' } })] }])]
    const a = armarArbol(w)
    expect(a.hijasDe.get('w1:p1')!.map((n) => n.agent.pane_id)).toEqual(['w1:p2'])
  })

  it('madre igual a sí misma y ciclo A↔B se cortan', () => {
    const a = armarArbol(casos.ciclo())
    expect(a.hijasDe.size).toBe(0)
    expect(a.workspaces[0].tabs[0].agents.map((x) => x.pane_id)).toEqual(['w1:p1', 'w1:p2', 'w1:p3'])
  })

  it('nieta bajo su hija', () => {
    const a = armarArbol(casos.nieta())
    expect(a.hijasDe.get('w2:p1')!.map((n) => n.agent.pane_id)).toEqual(['w3:p1'])
    expect(descendientes(a.hijasDe.get('w1:p1')!).map((x) => x.pane_id)).toEqual(['w2:p1', 'w3:p1'])
    expect(a.workspaces[0].ayudantes!.map((x) => x.pane_id)).toEqual(['w2:p1', 'w3:p1'])
    expect(a.clavesMadres.has('s-m')).toBe(true)
    expect(a.clavesMadres.has('s-h')).toBe(true)
  })

  it('hijas en orden del tablero', () => {
    const w = [
      ws('w1', [{ id: 'w1:t1', agents: [ag('w1:p1', { session_id: 's-m' })] }]),
      ws('w2', [{ id: 'w2:t1', agents: [hija('w2:p1', 's-m', 'w1:p1'), hija('w2:p2', 's-m', 'w1:p1')] }]),
      ws('w3', [{ id: 'w3:t1', agents: [hija('w3:p1', 's-m', 'w1:p1')] }]),
    ]
    expect(armarArbol(w).hijasDe.get('w1:p1')!.map((n) => n.agent.pane_id)).toEqual(['w2:p1', 'w2:p2', 'w3:p1'])
  })

  it('pestaña vacía por sacar hijas se oculta; la que ya estaba vacía se queda; una pestaña con terminal no se oculta', () => {
    const w = [
      ws('w1', [{ id: 'w1:t1', agents: [ag('w1:p1', { session_id: 's-m' })] }]),
      ws('w2', [
        { id: 'w2:t1', agents: [hija('w2:p1', 's-m', 'w1:p1')] },
        { id: 'w2:t2', agents: [] },
        { id: 'w2:t3', agents: [hija('w2:p2', 's-m', 'w1:p1')], terminales: [{}] },
      ]),
      ws('w3', [{ id: 'w3:t1', agents: [hija('w3:p1', 's-m', 'w1:p1')] }]),
    ]
    const a = armarArbol(w)
    expect(a.workspaces.map((x) => x.id)).toEqual(['w1', 'w2'])
    expect(a.workspaces[1].tabs.map((t) => t.id)).toEqual(['w2:t2', 'w2:t3'])
  })

  it('el estado del espacio se recalcula sin la hija que se fue: la tarjeta de Ando no queda trabajando, la de la madre sí', () => {
    const w = [
      ws('w1', [{ id: 'w1:t1', agents: [ag('w1:p1', { session_id: 's-m' })] }]),
      { ...ws('w2', [{ id: 'w2:t1', agents: [ag('w2:p1'), hija('w2:p2', 's-m', 'w1:p1', { status: 'working' })] }]), status: 'working' } as Workspace,
    ]
    const a = armarArbol(w)
    const ando = a.workspaces.find((x) => x.id === 'w2')!
    const madre = a.workspaces.find((x) => x.id === 'w1')!
    expect(ando.status).toBe('idle')
    expect(wsFlags(ando).working).toBe(false)
    expect(wsFlags(madre).working).toBe(true)
  })

  it('un espacio sin hijas sacadas conserva el estado del back', () => {
    const w = [{ ...ws('w1', [{ id: 'w1:t1', agents: [ag('w1:p1')] }]), status: 'working' } as Workspace, ...casos.simple()]
    expect(armarArbol(w).workspaces[0].status).toBe('working')
  })

  it('ninguna fila se pierde ni se repite', () => {
    for (const k of Object.keys(casos)) invariante(casos[k]())
  })
})

describe('casos borde', () => {
  it('pane_id repetido: la segunda aparición queda en su lugar, sin madre ni hijas', () => {
    const w = [
      ws('w1', [{ id: 'w1:t1', agents: [ag('w1:p1', { session_id: 's-m' })] }]),
      ws('w2', [{ id: 'w2:t1', agents: [hija('w2:p1', 's-m', 'w1:p1')] }]),
      ws('w3', [{ id: 'w3:t1', agents: [ag('w2:p1', { session_id: 's-x' })] }]),
    ]
    const a = armarArbol(w)
    expect(a.workspaces.map((x) => x.id)).toEqual(['w1', 'w3'])
    expect(a.hijasDe.get('w1:p1')!.map((n) => n.agent.pane_id)).toEqual(['w2:p1'])
    expect(a.workspaces[1].tabs[0].agents[0].session_id).toBe('s-x')
    invariante(w)
  })

  it('ciclo con cola: A cuelga de B y B, C quedan en primer nivel', () => {
    const w = [ws('w1', [{ id: 'w1:t1', agents: [
      ag('w1:p1', { session_id: 'a', origen: { session_id: 'b', pane_id: 'w1:p2' } }),
      ag('w1:p2', { session_id: 'b', origen: { session_id: 'c', pane_id: 'w1:p3' } }),
      ag('w1:p3', { session_id: 'c', origen: { session_id: 'b', pane_id: 'w1:p2' } }),
    ] }])]
    const a = armarArbol(w)
    expect(a.workspaces[0].tabs[0].agents.map((x) => x.pane_id)).toEqual(['w1:p2', 'w1:p3'])
    expect(a.hijasDe.get('w1:p2')!.map((n) => n.agent.pane_id)).toEqual(['w1:p1'])
    invariante(w)
  })

  it('session_id vacío resuelve por pane', () => {
    const w = [ws('w1', [{ id: 'w1:t1', agents: [ag('w1:p1', { session_id: '' }), ag('w1:p2', { origen: { pane_id: 'w1:p1' } })] }])]
    expect(claveMadre({ session_id: '', pane_id: 'w1:p1' })).toBe('pane:w1:p1')
    expect(armarArbol(w).clavesMadres.has('pane:w1:p1')).toBe(true)
  })
})

describe('resumenAyudantes', () => {
  it('cuenta preguntan y terminaron sobre todas las descendientes', () => {
    const w = [
      ws('w1', [{ id: 'w1:t1', agents: [ag('w1:p1', { session_id: 's-m' })] }]),
      ws('w2', [{ id: 'w2:t1', agents: [
        hija('w2:p1', 's-m', 'w1:p1', { asks_user: true, session_id: 's-h' }),
        hija('w2:p2', 's-m', 'w1:p1', { status: 'working' }),
        hija('w2:p3', 's-m', 'w1:p1', { status: 'done' }),
        hija('w2:p4', 's-h', 'w2:p1', { status: 'working' }),
      ] }]),
    ]
    const a = armarArbol(w)
    expect(resumenAyudantes(a.hijasDe.get('w1:p1')!)).toEqual({ total: 4, preguntan: 1, terminaron: 1 })
  })

  it('una idle con estado cerrado (sin falta ni pide) cuenta en terminaron', () => {
    const w = [
      ws('w1', [{ id: 'w1:t1', agents: [
        ag('w1:p1', { session_id: 's-m' }),
        hija('w1:p2', 's-m', 'w1:p1', { status: 'idle', estado: { hizo: 'Migró la columna' } }),
        hija('w1:p3', 's-m', 'w1:p1', { status: 'idle', estado: { hizo: 'A medias', falta: 'Tests' } }),
      ] }]),
    ]
    expect(resumenAyudantes(armarArbol(w).hijasDe.get('w1:p1')!)).toEqual({ total: 2, preguntan: 0, terminaron: 1 })
  })

  it('una blocked cuenta en preguntan', () => {
    const w = [
      ws('w1', [{ id: 'w1:t1', agents: [ag('w1:p1', { session_id: 's-m' }), hija('w1:p2', 's-m', 'w1:p1', { status: 'blocked' })] }]),
    ]
    expect(resumenAyudantes(armarArbol(w).hijasDe.get('w1:p1')!).preguntan).toBe(1)
  })
})

describe('claveMadre', () => {
  it('usa session_id o, sin él, el pane', () => {
    expect(claveMadre({ session_id: 's', pane_id: 'w1:p1' })).toBe('s')
    expect(claveMadre({ session_id: null, pane_id: 'w1:p1' })).toBe('pane:w1:p1')
  })
})

describe('hijaTerminada', () => {
  it('done es terminada', () => {
    expect(hijaTerminada(ag('p', { status: 'done' }))).toBe(true)
  })
  it('idle con estado sin falta ni pide es terminada (Ando ya la vio y done pasó a idle)', () => {
    expect(hijaTerminada(ag('p', { status: 'idle', estado: { hizo: 'Listo' } }))).toBe(true)
  })
  it('idle con estado que trae falta o pide no es terminada', () => {
    expect(hijaTerminada(ag('p', { status: 'idle', estado: { hizo: 'A medias', falta: 'Tests' } }))).toBe(false)
    expect(hijaTerminada(ag('p', { status: 'idle', estado: { pide: '¿Sigo?' } }))).toBe(false)
  })
  it('idle sin estado no es terminada', () => {
    expect(hijaTerminada(ag('p', { status: 'idle' }))).toBe(false)
    expect(hijaTerminada(ag('p', { status: 'idle', estado: null }))).toBe(false)
  })
  it('trabajando, con fondo, preguntando o bloqueada con un estado viejo no es terminada', () => {
    const viejo = { hizo: 'Tramo anterior' }
    expect(hijaTerminada(ag('p', { status: 'working', estado: viejo }))).toBe(false)
    expect(hijaTerminada(ag('p', { status: 'idle', estado: viejo, fondo: [{ tipo: 'agente' }] as Agent['fondo'] }))).toBe(false)
    expect(hijaTerminada(ag('p', { status: 'idle', estado: viejo, asks_user: true }))).toBe(false)
    expect(hijaTerminada(ag('p', { status: 'blocked', estado: viejo }))).toBe(false)
  })
})
