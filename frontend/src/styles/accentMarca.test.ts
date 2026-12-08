import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const leer = (rel: string) => readFileSync(new URL(`../${rel}`, import.meta.url).pathname, 'utf8')

const indicadores: Array<[string, string[]]> = [
  ['components/MobileTabs.vue', ['.slider::after', '.badge.dot']],
  ['components/TopBar.vue', ['.sec-dot']],
  ['components/WorkspaceCard.vue', ['.new-dot']],
  ['components/AgentRow.vue', ['.new-chip i']],
  ['components/LoginScreen.vue', ['.accepted .dot', '.pin-caret']],
  ['components/PlanBarra.vue', ['.prog i']],
  ['components/TabLine.vue', ['.fill']],
  ['components/HistorialBars.vue', ['.col.on .fill']],
  ['components/Divisor.vue', ['.linea', '.arrastrando .grip b']],
  ['components/SegmentsView.vue', ['.segs :deep(.caret)']],
  ['components/PreguntasDock.vue', ['.dot']],
  ['components/QuestionStepper.vue', ['.seg i::after']],
  ['components/NotasView.vue', ['.anotar-sello', '.dk-sello.apunte']],
  ['components/NotaTarjeta.vue', ['.nota-sello']],
  ['components/CambiosCabecera.vue', ['.punto']],
  ['components/DiagramaCard.vue', ['.notas li::before']],
  ['components/ReunionCard.vue', ['.puntos li::before']],
  ['components/ListaAvisos.vue', ['.item.nuevo .ico::after']],
  ['components/VozStrip.vue', ['.dots i']],
  ['components/DemoAviso.vue', ['.demo-dot']],
  ['components/BibliotecaView.vue', ['.pip', '.side.resizing .resizer::after']],
]

function cuerpos(src: string, selector: string): string[] {
  const out: string[] = []
  for (const m of src.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (m[1].split(',').map((s) => s.trim()).includes(selector)) out.push(m[2])
  }
  return out
}

describe('indicadores sin texto usan --accent-marca', () => {
  it('base.css define --accent-marca en ambos temas como alias de --accent', () => {
    const css = leer('styles/base.css')
    expect(css.match(/--accent-marca:\s*var\(--accent\);/g)?.length).toBe(2)
  })

  it('ningun indicador listado usa --accent-fill', () => {
    const malos: string[] = []
    for (const [rel, sels] of indicadores) {
      const src = leer(rel)
      for (const sel of sels) {
        const bodies = cuerpos(src, sel)
        if (!bodies.length) malos.push(`${rel} ${sel}: no encontrado`)
        else if (bodies.some((b) => /var\(--accent-fill\)/.test(b))) malos.push(`${rel} ${sel}`)
        else if (!bodies.some((b) => /var\(--accent-marca\)/.test(b))) malos.push(`${rel} ${sel}: sin --accent-marca`)
      }
    }
    expect(malos).toEqual([])
  })
})

const vues = import.meta.glob('../**/*.vue', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

describe('texto sobre fondos suaves', () => {
  it('ninguna regla pone --accent-ink (claro en tema claro) sobre --accent-soft', () => {
    const malos: string[] = []
    for (const [f, src] of Object.entries(vues)) {
      for (const m of src.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (/(?:^|[;\s])color:\s*var\(--accent-ink\)/.test(m[2]) && /background(?:-color)?:\s*var\(--accent-soft\)/.test(m[2])) malos.push(`${f} ${m[1].trim()}`)
      }
    }
    expect(malos).toEqual([])
  })
})

describe('TopBar a 320px', () => {
  const css = leer('components/TopBar.vue')
  it('el readout compacto se encoge antes que el resto', () => {
    const b = cuerpos(css, '.compact .readout').join(';')
    expect(b).toMatch(/min-width:\s*0/)
    expect(b).toMatch(/flex:\s*0 1 auto/)
    expect(b).toMatch(/overflow:\s*hidden/)
  })
  it('a 340px o menos la barra compacta reduce padding lateral y huecos', () => {
    expect(css).toMatch(/@media \(max-width: 340px\)\s*\{[^@]*\.compact\s*\{[^}]*padding-left:\s*8px[^}]*padding-right:\s*8px/)
  })
})
