import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const leer = (f: string) => readFileSync(new URL(f, import.meta.url).pathname, 'utf8')
const estilo = (sfc: string) => sfc.slice(sfc.indexOf('<style'))
const app = estilo(leer('../App.vue'))
const barra = estilo(leer('../components/TopBar.vue'))

/** Cuerpo de la primera regla cuyo selector es exactamente `sel`, fuera o dentro de un @media. */
function regla(css: string, sel: string): string {
  const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return css.match(new RegExp(`(?:^|[}\\n])\\s*${esc}\\s*\\{([^}]*)\\}`))?.[1] ?? ''
}

/** Contenido del bloque @media con esa condición. */
function media(css: string, cond: string): string {
  const i = css.indexOf(`@media ${cond}`)
  if (i < 0) return ''
  let j = css.indexOf('{', i) + 1
  const ini = j
  let d = 1
  while (j < css.length && d > 0) {
    if (css[j] === '{') d++
    else if (css[j] === '}') d--
    j++
  }
  return css.slice(ini, j - 1)
}

describe('la app entra en el ancho de la ventana', () => {
  it('la columna del shell no crece con el contenido de la barra', () => {
    // Con `1fr` a secas la columna mide al menos el min-content de la barra y empuja el panel derecho fuera de la ventana.
    expect(regla(app, '.shell')).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/)
  })

  it('el resumen de la barra puede achicarse en vez de empujar lo de la derecha', () => {
    const r = regla(barra, '.readout')
    expect(r).toMatch(/min-width:\s*0/)
    expect(r).toMatch(/flex:\s*0 1 auto/)
  })

  it('debajo de 1600px los chips del resumen quedan con ícono y número', () => {
    expect(media(barra, '(max-width: 1599px)')).toMatch(/\.lbl\s*\{[^}]*display:\s*none/)
  })

  it('debajo de 1280px la hora, el texto de conexión y el de buscar se esconden', () => {
    const m = media(barra, '(max-width: 1279px)')
    expect(m).toMatch(/\.clock/)
    expect(m).toMatch(/\.conn-lbl/)
    expect(m).toMatch(/\.search-lbl/)
  })
})

describe('la cabecera de la sesión en el celu', () => {
  const chat = estilo(leer('../components/SessionChatView.vue'))
  it('las acciones no se achican por debajo de su contenido mientras entren en su tope', () => {
    // Con flex-shrink 1 el título y las acciones se reparten la falta y el botón de Cambios quedaba cortado a 390px.
    const m = media(chat, '(max-width: 1023px)')
    const r = m.match(/\.head :deep\(\.vh-actions\)\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(r).toMatch(/flex:\s*0 0 auto/)
    expect(r).toMatch(/max-width:\s*45%/)
  })
})

describe('aviso de la demo', () => {
  const demo = estilo(leer('../components/DemoAviso.vue'))
  it('en escritorio va abajo a la izquierda y no tapa el botón de enviar del chat', () => {
    const r = regla(demo, '.demo')
    expect(r).toMatch(/left:\s*max\(12px,\s*env\(safe-area-inset-left\)\)/)
    expect(r).not.toMatch(/(^|\s)right:/)
  })
})
