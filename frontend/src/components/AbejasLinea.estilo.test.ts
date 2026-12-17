import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const leer = (f: string) => readFileSync(new URL(`./${f}`, import.meta.url).pathname, 'utf8')
const estilo = (src: string) => src.match(/<style[^>]*>([\s\S]*?)<\/style>/)?.[1] ?? ''
const regla = (css: string, sel: string) => {
  const esc = sel.replace(/[.[\]()>*+]/g, '\\$&').replace(/\s+/g, '\\s*')
  return css.match(new RegExp(`(?:^|[}\\s])${esc}\\s*\\{([^}]*)\\}`))?.[1] ?? ''
}
const valor = (cuerpo: string, prop: string) => new RegExp(`(?:^|[;\\s])${prop}:\\s*([^;]+);`).exec(cuerpo)?.[1]?.trim()
const izquierda = (v: string) => {
  const p = v.trim().split(/\s+/)
  return p[p.length === 4 ? 3 : 1 % p.length]
}
const valorRaiz = (hoja: string, sel: string, prop: string) => {
  const esc = sel.replace(/[.-]/g, '\\$&')
  for (const m of hoja.matchAll(new RegExp(`\\n${esc}\\s*\\{([^}]*)\\}`, 'g'))) {
    const v = valor(m[1]!, prop)
    if (v) return v
  }
  return undefined
}

const css = estilo(leer('AbejasLinea.vue'))
const cssFila = estilo(leer('AbejaFila.vue'))
const cssPunto = estilo(leer('PuntoAbeja.vue'))
const cssEnjambre = estilo(leer('PuntosAbejas.vue'))
const cssReina = estilo(leer('AgentRow.vue'))
const todas = [css, cssFila, cssPunto, cssEnjambre]

describe('Puntos: estilo de las abejas', () => {
  it('la lista crece con grid-template-rows y las filas entran con opacity y transform', () => {
    expect(regla(css, '.plana')).toMatch(/grid-template-rows:\s*0fr/)
    expect(regla(css, '.plana.abierto')).toMatch(/grid-template-rows:\s*1fr/)
    const r = regla(css, '.lista > .reng')
    const props = (/transition:\s*([^;]+);/.exec(r)?.[1] ?? '').split(',').map((p) => p.trim().split(/\s+/)[0]).sort()
    expect(props).toEqual(['opacity', 'transform'])
  })

  it('el punto y el enjambre se mueven solo con transform y opacity', () => {
    for (const c of [cssPunto, cssEnjambre]) {
      for (const m of c.matchAll(/@keyframes\s+[\w-]+\s*\{([\s\S]*?)\}\s*\}/g)) expect(m[1]).not.toMatch(/(?:^|[{;\s])(width|height|top|left|margin|background)\s*:/)
      for (const m of c.matchAll(/transition:\s*([^;]+);/g)) {
        for (const p of m[1]!.split(',').map((x) => x.trim().split(/\s+/)[0])) expect(['transform', 'opacity', 'background-color', 'none']).toContain(p)
      }
    }
  })

  it('con movimiento reducido o suave todo queda quieto', () => {
    for (const c of todas) {
      expect(c).toMatch(/@media \(prefers-reduced-motion: reduce\)/)
      expect(c).toMatch(/:root\[data-motion='soft'\]/)
    }
    expect(cssPunto).toMatch(/prefers-reduced-motion: reduce\)\s*\{[^}]*\.pto \.zum,\s*\.pto i \{ animation: none/)
  })

  it('zonas de 44 px, hover solo con puntero fino y sin transition: all', () => {
    expect(regla(css, '.linea')).toMatch(/min-height:\s*44px/)
    expect(regla(cssFila, '.reng-cuerpo')).toMatch(/min-height:\s*44px/)
    for (const c of todas) {
      expect(c).not.toMatch(/transition:\s*all/)
      const fuera = c.replace(/@media\s*\(hover:\s*hover\)\s*and\s*\(pointer:\s*fine\)\s*\{[\s\S]*?\}\s*\}/g, '')
      expect(fuera).not.toMatch(/:hover/)
    }
  })

  it('la sesión (abeja larga) lleva aro en el punto; sin íconos de reina ni abeja', () => {
    expect(regla(cssPunto, '.pto.larga i')).toMatch(/outline:\s*1\.5px solid var\(--c\)/)
    for (const f of ['AbejasLinea.vue', 'AbejaFila.vue', 'PuntoAbeja.vue', 'PuntosAbejas.vue', 'SubagentesStrip.vue']) {
      expect(leer(f)).not.toMatch(/<Icon[^>]*name="(bee|abeja|queen|reina|crown)"/)
    }
  })

  it('la línea arranca donde arranca el contenido de la fila de la reina', () => {
    expect(valor(regla(css, '.abejas'), 'margin-left')).toBe(izquierda(valorRaiz(cssReina, '.head', 'padding')!))
  })
})
