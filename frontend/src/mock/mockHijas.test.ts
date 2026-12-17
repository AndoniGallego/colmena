// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { armarArbol, hijaTerminada } from '../lib/arbolHijas'
import { abejasDeReina, resumenAbejas } from '../lib/abejas'
import { tituloTarjeta } from '../lib/cardTitle'
import { seed } from './mockApi'
import { tableroPeor } from './mockPeor'

describe('mock con hijas', () => {
  it('cuelga las abejas de w1:p1 (también la de wG:p1, que vive en otro espacio que queda oculto)', () => {
    const { workspaces, hijasDe } = armarArbol(seed().workspaces)
    expect(workspaces.find((w) => w.id === 'wG')).toBeUndefined()
    expect(hijasDe.get('w1:p1')!.map((n) => n.agent.pane_id)).toEqual(['w1:p4', 'w1:p5', 'wG:p1'])
    expect(hijasDe.get('wG:p1')![0]!.agent.pane_id).toBe('wG:p2')
    const reina = seed().workspaces.flatMap((w) => w.tabs.flatMap((t) => t.agents)).find((a) => a.pane_id === 'w1:p1')!
    expect(resumenAbejas(abejasDeReina(reina, hijasDe.get('w1:p1')!))).toEqual({ total: 8, trabajando: 5, necesitan: 1, volvieron: 2 })
  })
  it('las hijas muestran títulos de sesión y la terminada ya vista queda idle con su estado', () => {
    const { hijasDe } = armarArbol(seed().workspaces)
    const nodos = [...hijasDe.get('w1:p1')!, ...hijasDe.get('wG:p1')!]
    const titulos = nodos.map((n) => tituloTarjeta(n.agent.title, n.agent.doing, n.tabLabel))
    expect(titulos).toEqual(['Tarjetas de recetas', 'Revisión del filtro por ingrediente', 'Favoritos y lista de compras', 'Pruebas de la lista de compras'])
    const terminada = nodos[1]!.agent
    expect(terminada.status).toBe('idle')
    expect(terminada.estado?.hizo).toBeTruthy()
    expect(hijaTerminada(terminada)).toBe(true)
  })
  it('el peor caso cuelga 25 hijas de peor0:p1', () => {
    expect(armarArbol(tableroPeor().workspaces).hijasDe.get('peor0:p1')!.length).toBe(25)
  })
})
