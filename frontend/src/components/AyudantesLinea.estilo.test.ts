import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const leer = (f: string) => readFileSync(new URL(`./${f}`, import.meta.url).pathname, 'utf8')
const estilo = (src: string) => src.match(/<style[^>]*>([\s\S]*?)<\/style>/)?.[1] ?? ''
const regla = (css: string, sel: string) => {
  const esc = sel.replace(/[.[\]()>*+]/g, '\\$&').replace(/\s+/g, '\\s*')
  return css.match(new RegExp(`(?:^|[}\\s])${esc}\\s*\\{([^}]*)\\}`))?.[1] ?? ''
}
function bloque(css: string, cabeza: RegExp): string {
  const m = cabeza.exec(css)
  if (!m) return ''
  let depth = 1
  let i = m.index + m[0].length
  const ini = i
  while (i < css.length && depth > 0) {
    if (css[i] === '{') depth++
    else if (css[i] === '}') depth--
    i++
  }
  return css.slice(ini, i - 1)
}

const css = estilo(leer('AyudantesLinea.vue'))
const cssHija = estilo(leer('HijaRow.vue'))
const cssFila = estilo(leer('AgentRow.vue'))
/** Lado izquierdo de un shorthand de padding (1 a 4 valores). */
const izquierda = (v: string) => {
  const p = v.trim().split(/\s+/)
  return p[p.length === 4 ? 3 : 1 % p.length]
}
const valor = (cuerpo: string, prop: string) => new RegExp(`(?:^|[;\\s])${prop}:\\s*([^;]+);`).exec(cuerpo)?.[1]?.trim()
/** El primer valor de `prop` entre las reglas de raíz cuyo selector es exactamente `sel` (puede haber varias). */
const valorRaiz = (hoja: string, sel: string, prop: string) => {
  const esc = sel.replace(/[.-]/g, '\\$&')
  for (const m of hoja.matchAll(new RegExp(`\\n${esc}\\s*\\{([^}]*)\\}`, 'g'))) {
    const v = valor(m[1]!, prop)
    if (v) return v
  }
  return undefined
}

describe('AyudantesLinea: estilo', () => {
  it('el cuerpo crece con grid-template-rows en 200 ms', () => {
    const c = regla(css, '.ayudantes-cuerpo')
    expect(c).toMatch(/display:\s*grid/)
    expect(c).toMatch(/grid-template-rows:\s*0fr/)
    expect(c).toMatch(/transition:\s*grid-template-rows var\(--dur-2\) var\(--ease-out\)/)
    expect(regla(css, '.ayudantes-cuerpo.abierto')).toMatch(/grid-template-rows:\s*1fr/)
  })

  it('las hijas entran con opacity y transform, con desfase solo al abrir', () => {
    const h = regla(css, '.ayudantes-lista > .hija')
    expect(h).toMatch(/opacity:\s*0/)
    expect(h).toMatch(/transform:\s*translateY\(-4px\)/)
    const tr = /transition:\s*([^;]+);/.exec(h)?.[1] ?? ''
    const props = tr.split(',').map((p) => p.trim().split(/\s+/)[0]).sort()
    expect(props).toEqual(['opacity', 'transform'])
    expect(h).not.toMatch(/transition-delay/)
    const abierta = regla(css, '.ayudantes-cuerpo.abierto > .ayudantes-lista > .hija')
    expect(abierta).toMatch(/opacity:\s*1/)
    expect(abierta).toMatch(/transition-delay:\s*min\(calc\(var\(--i\) \* 30ms\), 120ms\)/)
    expect(css.match(/transition-delay/g)).toHaveLength(1)
  })

  it('movimiento suave y reduced-motion también apagan color, fondo y escala de la línea y la fila de hija', () => {
    const reducido = bloque(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{/)
    expect(reducido).toMatch(/\.ayudantes-linea[\s,{]/)
    const suave = [...css.matchAll(/(:root\[data-motion='soft'\][^{]*)\{([^}]*)\}/g)]
    expect(suave.some((m) => /\.ayudantes-linea[\s,]/.test(m[1]! + ' ') && /transition:\s*none/.test(m[2]!))).toBe(true)
    const reducidoHija = bloque(cssHija, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{/)
    expect(reducidoHija).toMatch(/\.hija-abrir/)
    expect(reducidoHija).toMatch(/\.hija-cerrar/)
    const suaveHija = [...cssHija.matchAll(/(:root\[data-motion='soft'\][^{]*)\{([^}]*)\}/g)]
    expect(suaveHija.some((m) => /\.hija-abrir/.test(m[1]!) && /\.hija-cerrar/.test(m[1]!) && /transition:\s*none/.test(m[2]!))).toBe(true)
  })

  it('movimiento suave y reduced-motion no animan', () => {
    const suave = [...css.matchAll(/:root\[data-motion='soft'\][^{]*\{([^}]*)\}/g)].map((m) => m[1])
    expect(suave.length).toBeGreaterThan(0)
    expect(suave.every((b) => /transition:\s*none/.test(b))).toBe(true)
    const reducido = bloque(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{/)
    expect(reducido).toMatch(/\.ayudantes-cuerpo/)
    expect(reducido).toMatch(/\.hija/)
    expect(reducido).toMatch(/transition:\s*none/)
  })

  it('la línea es de un renglón, táctil y ámbar con tokens si alguna pregunta', () => {
    const l = regla(css, '.ayudantes-linea')
    expect(l).toMatch(/white-space:\s*nowrap/)
    expect(l).toMatch(/text-overflow:\s*ellipsis/)
    expect(l).toMatch(/min-height:\s*44px/)
    const p = regla(css, '.ayudantes-linea.pregunta')
    expect(p).toMatch(/var\(--st-blocked\)/)
    expect(p).toMatch(/var\(--st-blocked-soft\)/)
    expect(p).not.toMatch(/height|padding|font-size|margin/)
  })

  it('el ámbar solo cambia color: ni borde, ni relleno, ni peso, ni alto', () => {
    const bloques = [...css.matchAll(/\.ayudantes-linea\.pregunta(?::hover)?\s*\{([^}]*)\}/g)].map((m) => m[1]!)
    expect(bloques.length).toBeGreaterThanOrEqual(2)
    for (const b of bloques) {
      expect(b).not.toMatch(/(?:^|[;\s])border(?:-[a-z-]+)?\s*:/)
      expect(b).not.toMatch(/padding|font-weight|(?:min-)?height/)
    }
  })

  it('línea guía a la izquierda y sin transition: all', () => {
    expect(regla(css, '.ayudantes-lista')).toMatch(/border-left:\s*1px solid var\(--line-2\)/)
    for (const c of [css, cssHija]) expect(c).not.toMatch(/transition:\s*all/)
  })

  it('hover solo con puntero fino', () => {
    for (const c of [css, cssHija]) {
      const fuera = c.replace(/@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)\s*\{[\s\S]*?\}\s*\}/g, '')
      expect(fuera).not.toMatch(/:hover/)
    }
  })

  it('el borde de la línea arranca donde arranca el contenido de la fila madre', () => {
    expect(valor(regla(css, '.ayudantes-linea'), 'margin-left')).toBeUndefined()
    expect(valor(regla(css, '.ayudantes'), 'margin-left')).toBe(izquierda(valorRaiz(cssFila, '.head', 'padding')!))
    expect(valor(regla(css, ".ayudantes:not([data-nivel='1'])"), 'margin-left')).toBe(izquierda(valorRaiz(cssHija, '.hija-abrir', 'padding')!))
  })
})
