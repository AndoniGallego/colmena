import { describe, expect, it } from 'vitest'
import { armarArbol } from '../lib/arbolHijas'
import { abejasDeReina, resumenAbejas } from '../lib/abejas'
import { summarize } from '../state/boardReducer'
import { esDatosPeor, tableroPeor } from './mockPeor'

const agentes = () => tableroPeor().workspaces.flatMap((w) => w.tabs.flatMap((t) => t.agents))

describe('tableroPeor', () => {
  it('trae 40 sesiones con ids únicos', () => {
    const b = tableroPeor()
    expect(b.workspaces).toHaveLength(40)
    expect(new Set(b.workspaces.map((w) => w.id)).size).toBe(40)
  })
  it('tiene nombres y rutas larguísimos', () => {
    const b = tableroPeor()
    expect(Math.max(...b.workspaces.map((w) => w.label.length))).toBeGreaterThan(120)
    const cwds = b.workspaces.flatMap((w) => w.tabs.flatMap((t) => (t.terminales ?? []).map((x) => x.cwd)))
    expect(Math.max(...cwds.map((c) => c.length))).toBeGreaterThan(120)
    expect(Math.max(...agentes().map((a) => a.title.length))).toBeGreaterThan(120)
  })
  it('mezcla emoji y otros alfabetos', () => {
    const txt = tableroPeor().workspaces.map((w) => w.label).join('')
    expect(txt).toMatch(/\p{Extended_Pictographic}/u)
    expect(txt).toMatch(/\p{Script=Han}/u)
    expect(txt).toMatch(/\p{Script=Arabic}/u)
    expect(txt).toMatch(/\p{Script=Cyrillic}/u)
  })
  it('cubre conteos de 0, 1 y miles de sesiones por estado', () => {
    const ag = agentes()
    const n = (f: (a: (typeof ag)[number]) => boolean) => ag.filter(f).length
    expect(n((a) => a.status === 'blocked')).toBe(0)
    expect(n((a) => a.asks_user && !a.origen)).toBe(1)
    expect(n((a) => !!a.termino)).toBeGreaterThan(5)
  })
  it('incluye usos de 0, 1 y miles', () => {
    const usos = agentes().map((a) => a.uso?.total)
    expect(usos).toContain(0)
    expect(usos).toContain(1)
    expect(Math.max(...usos.map((u) => u ?? 0))).toBeGreaterThanOrEqual(1000)
  })
})

describe('chips de la barra', () => {
  it('algún estado llega a 1000 o más para mostrar 999+', () => {
    expect(summarize(tableroPeor()).working).toBeGreaterThanOrEqual(1000)
  })
})

describe('esDatosPeor', () => {
  it('solo con datos=peor y en desarrollo', () => {
    expect(esDatosPeor('?mock&datos=peor', true)).toBe(true)
    expect(esDatosPeor('?mock&datos=peor', false)).toBe(false)
    expect(esDatosPeor('?mock', true)).toBe(false)
    expect(esDatosPeor('?mock&datos=otro', true)).toBe(false)
  })
  it('peor38 cuelga 25 abejas de peor0:p1: 2 te necesitan y 4 volvieron', () => {
    const nodos = armarArbol(tableroPeor().workspaces).hijasDe.get('peor0:p1')!
    expect(nodos.every((n) => n.agent.pane_id.startsWith('peor38:'))).toBe(true)
    expect(resumenAbejas(abejasDeReina(agentes().find((a) => a.pane_id === 'peor0:p1')!, nodos))).toEqual({ total: 25, trabajando: 4, necesitan: 2, volvieron: 4 })
  })
})
