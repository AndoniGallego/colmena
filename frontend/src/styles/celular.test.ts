import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const leer = (f: string) => readFileSync(new URL(f, import.meta.url).pathname, 'utf8')
const base = leer('./base.css')
const html = leer('../../index.html')

function fueraDeMedia(css: string): string {
  let out = ''
  let i = 0
  while (i < css.length) {
    if (css.startsWith('@media', i)) {
      const abre = css.indexOf('{', i)
      let d = 1
      i = abre + 1
      while (i < css.length && d > 0) {
        if (css[i] === '{') d++
        else if (css[i] === '}') d--
        i++
      }
      continue
    }
    out += css[i++]
  }
  return out
}

describe('ajustes de celular', () => {
  it('html y body no rebotan nunca, no solo con la app instalada', () => {
    expect(fueraDeMedia(base)).toMatch(/html\s*,\s*body\s*\{[^}]*overscroll-behavior:\s*none/)
  })

  it('html fija el tamaño de texto en horizontal', () => {
    const bloque = fueraDeMedia(base).match(/(?:^|\n)html\s*\{([^}]*)\}/)?.[1] ?? ''
    expect(bloque).toMatch(/(?<!-)text-size-adjust:\s*100%/)
    expect(bloque).toMatch(/-webkit-text-size-adjust:\s*100%/)
  })

  it('los botones no se seleccionan al tocar', () => {
    const regla = fueraDeMedia(base).match(/button\s*,[^{]*\.btn-[^{]*\{([^}]*)\}/)?.[1] ?? ''
    expect(regla).toMatch(/(?<!-)user-select:\s*none/)
    expect(regla).toMatch(/-webkit-user-select:\s*none/)
    const sel = fueraDeMedia(base).match(/(button\s*,[^{]*\.btn-[^{]*)\{/)?.[1] ?? ''
    for (const s of ["[role='button']", '.btn-primary', '.btn-ghost', '.btn-danger', '.btn-back', '.btn-link']) {
      expect(sel, s).toContain(s)
    }
  })

  it('las metas theme-color coinciden con el --bg de cada tema', () => {
    expect(html).toMatch(/content="#0c0e0d"\s+media="\(prefers-color-scheme: dark\)"/)
    expect(html).toMatch(/content="#f3f5f1"\s+media="\(prefers-color-scheme: light\)"/)
    expect(html).toMatch(/html\[data-theme='light'\]\s*\{\s*background:\s*#f3f5f1/)
    expect(html).not.toContain('#f1efe7')
  })

  it('el head carga tema-inicial.js bloqueante, sin script inline que bloquee la CSP', () => {
    expect(html).toMatch(/<head>[\s\S]*<script src="\/tema-inicial\.js"><\/script>[\s\S]*<\/head>/)
    expect(html).not.toMatch(/<script>/)
    expect(html).not.toMatch(/<script[^>]*\b(async|defer)\b/)
  })

  it('tema-inicial.js fija también las metas con el tema guardado', () => {
    const script = leer('../../public/tema-inicial.js')
    expect(script).toContain("querySelectorAll('meta[name=\"theme-color\"]')")
    expect(script).toContain('#f3f5f1')
    expect(script).toContain('#0c0e0d')
  })
})
