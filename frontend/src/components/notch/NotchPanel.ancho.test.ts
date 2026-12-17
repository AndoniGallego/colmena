import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const leer = (f: string) => {
  const sfc = readFileSync(new URL(f, import.meta.url).pathname, 'utf8')
  return sfc.slice(sfc.indexOf('<style'))
}

/** Cuerpo de la primera regla cuyo selector es exactamente `sel`. */
function regla(css: string, sel: string): string {
  const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return css.match(new RegExp(`(?:^|[}\\n])\\s*${esc}\\s*\\{([^}]*)\\}`))?.[1] ?? ''
}

/*
 * Las pilas del panel son grillas de una columna. Con la columna implícita (`auto`), el texto que no corta (el resumen,
 * el renglón de una tarjeta, un ítem de Hoy) estira la columna a su ancho natural y todo el panel se sale de los 440 px
 * de la ventana, cortado a la derecha. `minmax(0, 1fr)` deja que manden los recortes con "…".
 */
const PILAS: Array<[string, string[]]> = [
  ['./NotchPanel.vue', ['.panel']],
  ['./NotchTeToca.vue', ['.tarjetas', '.resto']],
  ['./NotchTrabajando.vue', ['.trabajando', '.filas', '.mas', '.todas']],
  ['./NotchHoy.vue', ['.hoy', '.caja', '.ayer', '.renglones', '.armando', '.fuentes']],
  ['./NotchTarjeta.vue', ['.esqueleto']],
]

describe('el panel abierto entra en el ancho de la ventana', () => {
  for (const [archivo, selectores] of PILAS) {
    const css = leer(archivo)
    for (const sel of selectores) {
      it(`${archivo} ${sel} es una columna que se puede achicar`, () => {
        const cuerpo = regla(css, sel)
        expect(cuerpo, `${sel} no está en ${archivo}`).toMatch(/display:\s*grid/)
        expect(cuerpo).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/)
      })
    }
  }
})
