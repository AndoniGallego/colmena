import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it, vi } from 'vitest'
import type { Subagente } from '../api/types'
import type { Abeja } from '../lib/abejas'
vi.mock('../state/session', () => ({ openSessionChat: vi.fn() }))
vi.mock('../state/cerrar', () => ({ openClose: vi.fn() }))

import SubagentesStrip from './SubagentesStrip.vue'

const mk = (id: string, estado: Subagente['estado'], segundos: number, paso: string): Subagente => ({ id, descripcion: `Tarea ${id}`, tipo: '', modelo: 'sonnet', estado, inicio: '', segundos, paso, tokens: null })
const codex: Abeja = { id: 't:1', tipo: 'fondo', nombre: 'migración de avisos', estado: 'trabajando', paso: '', ia: 'Codex', origen: '', cantidad: 1 }
const sesion: Abeja = { id: 'p:1', tipo: 'sesion', nombre: 'estilos del notch', estado: 'trabajando', paso: 'Ajusta el radio', ia: '', origen: 'La lanzó la abeja «tests»', cantidad: 1 }

const render = (items: Subagente[], extra: Abeja[] = [], conteo?: Abeja[]) => renderToString(createSSRApp({ render: () => h(SubagentesStrip, { items, extra, conteo }) }))
/** Los puntos vivos del enjambre (las que vuelven quedan con «fuera»: suben y se apagan). */
const activos = (html: string) => (html.match(/class="lugar( fuera)?"/g) ?? []).filter((m) => !m.includes('fuera')).length

describe('SubagentesStrip: las abejas como puntos arriba del input', () => {
  it('con `conteo` dice lo mismo que el tablero aunque el hilo traiga otros subagentes', async () => {
    const delTablero: Abeja[] = [codex, sesion, { id: 's:x', tipo: 'subagentes', nombre: '3 subagentes', estado: 'trabajando', paso: '', ia: '', origen: '', cantidad: 3 }]
    const html = await render([mk('a', 'trabajando', 9, 'x'), mk('b', 'trabajando', 9, 'y')], [codex, sesion], delTablero)
    expect(html).toContain('5 abejas trabajando')
    expect(html).not.toContain('4 abejas trabajando')
  })

  it('con `conteo` vacío cuenta las del hilo: nunca «Terminaron las 0 abejas»', async () => {
    const html = await render([mk('a', 'termino', 9, 'x'), mk('b', 'termino', 9, 'y')], [], [])
    expect(html).not.toContain('0 abejas')
    expect(html).toContain('Terminaron las 2 abejas')
  })

  it('no muestra nada sin abejas', async () => {
    expect(await render([])).not.toContain('class="subs')
  })

  it('entra plegada: un punto por abeja que trabaja, el conteo y el paso del más reciente', async () => {
    const html = await render([mk('a', 'trabajando', 90, 'Leyendo transcript.py'), mk('b', 'trabajando', 10, 'Corriendo pruebas'), mk('c', 'termino', 5, 'Terminó')])
    expect(html).toContain('aria-expanded="false"')
    expect(html).toMatch(/class="drawer"[^>]*inert/)
    expect(html).toContain('2 abejas trabajando · 1 terminó')
    expect(html).toMatch(/class="now"[^>]*>Corriendo pruebas</)
    expect(activos(html)).toBe(2)
    expect(html).not.toContain('class="orb"')
  })

  it('si todas volvieron no queda ningún punto vivo', async () => {
    const html = await render([mk('c', 'termino', 5, 'Terminó')])
    expect(html).toContain('Terminó la abeja')
    expect(activos(html)).toBe(0)
  })

  it('suma las otras abejas de la sesión, planas, con la IA y «sesión» como detalle chico', async () => {
    const html = await render([mk('a', 'trabajando', 9, 'x')], [codex, sesion])
    expect(html).toContain('3 abejas trabajando')
    expect(html).toContain('Reina')
    expect(html).toMatch(/class="det"[^>]*>Codex</)
    expect(html).toMatch(/class="det"[^>]*>sesión</)
    expect(html).toContain('La lanzó la abeja «tests»')
    expect(html).not.toMatch(/[Hh]ija|[Nn]ieta|[Oo]brera/)
  })
})
