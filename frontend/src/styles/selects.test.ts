import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const src = new URL('..', import.meta.url).pathname
const base = readFileSync(join(src, 'styles/base.css'), 'utf8')

function vues(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = join(dir, d.name)
    return d.isDirectory() ? vues(p) : d.name.endsWith('.vue') ? [p] : []
  })
}

describe('selects de toda la app', () => {
  it('base.css les pone la misma flecha propia y saca la del sistema', () => {
    const regla = base.match(/select:not\(\[multiple\]\):not\(\[size\]\)\s*\{[^}]*\}/)?.[0] ?? ''
    expect(regla).toMatch(/appearance:\s*none/)
    expect(regla).toMatch(/background-image:[^;]*linear-gradient[^;]*!important/)
    expect(regla).toMatch(/padding-inline-end:[^;]*!important/)
  })

  it('en Chromium también se estiliza la lista que se despliega', () => {
    expect(base).toMatch(/@supports \(appearance: base-select\)/)
    expect(base).toMatch(/::picker\(select\)\s*\{[^}]*border-radius/)
    expect(base).toMatch(/@supports \(appearance: base-select\)\s*\{\s*select:not\(\[multiple\]\):not\(\[size\]\)\s*\{[^}]*align-items:\s*center/)
  })

  it('ninguna pantalla dibuja su propia flecha al lado de un select', () => {
    const conFlecha = vues(src).filter((f) => /<\/select>\s*<Icon name="(chevron|down)"/.test(readFileSync(f, 'utf8')))
    expect(conFlecha).toEqual([])
  })
})
