import { describe, expect, it } from 'vitest'
import kanban from './KanbanCard.vue?raw'
import timeline from './TimelineCard.vue?raw'
import grafico from './GraficoCard.vue?raw'

// --text-4 (oscuro ~3:1) y --text-3 sobre --surface-2 (oscuro 4,2:1) no llegan a 4,5:1; --text-2 sí en los dos temas.
describe('contraste de los tableros', () => {
  it('kanban y timeline no usan --text-4', () => {
    expect(kanban).not.toContain('var(--text-4)')
    expect(timeline).not.toContain('var(--text-4)')
  })
  it('los textos sobre --surface-2 usan --text-2', () => {
    const regla = (src: string, sel: string) =>
      [...src.slice(src.indexOf('<style')).matchAll(new RegExp(`(?:^|\\n)${sel}\\s*\\{[^}]*\\}`, 'g'))].map((m) => m[0]).join('\n')
    expect(regla(grafico, '\\.valor-eje,\\s*\\.etiqueta-eje')).toContain('var(--text-2)')
    expect(regla(kanban, '\\.detalle')).toContain('var(--text-2)')
    expect(regla(timeline, '\\.fecha')).toContain('var(--text-2)')
    expect(regla(timeline, '\\.detalle')).toContain('var(--text-2)')
  })
  it('los textos chicos de kanban y gráfico también usan --text-2', () => {
    const regla = (src: string, sel: string) =>
      [...src.slice(src.indexOf('<style')).matchAll(new RegExp(`(?:^|\\n)${sel}\\s*\\{[^}]*\\}`, 'g'))].map((m) => m[0]).join('\n')
    expect(regla(kanban, '\\.cuenta')).toContain('var(--text-2)')
    expect(regla(grafico, '\\.unidad')).toContain('var(--text-2)')
    expect(regla(grafico, '\\.ley-valor')).toContain('var(--text-2)')
    expect(regla(grafico, '\\.datos summary')).toContain('var(--text-2)')
    expect(regla(grafico, 'thead th')).toContain('var(--text-2)')
  })
})
