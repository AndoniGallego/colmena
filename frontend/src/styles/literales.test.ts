import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import permitidos from './literales-permitidos.json?raw'

/**
 * border-radius y box-shadow salen de los tokens de base.css (--r-*, --sombra-*). Un valor literal solo
 * vale si es único y raro y está en literales-permitidos.json; la lista solo se achica. Si el valor que
 * querés ya tiene token, usalo; si se repite 3 veces o más, creá el token.
 */
const vues = import.meta.glob('../**/*.vue', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const hojas = ['base.css', 'ui.css'].map((n) => readFileSync(new URL(`./${n}`, import.meta.url).pathname, 'utf8'))
const crudas: Record<string, string> = { ...vues, ...Object.fromEntries(hojas.map((h, i) => [`hoja${i}`, h])) }
const LIBRE = /^(none|inherit|initial|unset|0|var\(--[a-z0-9-]+\))(\s*!important)?$/i
const norm = (v: string) => v.replace(/\s+/g, ' ').replace(/\s*!important$/i, '').trim()

function literales(prop: string): string[] {
  const out = new Set<string>()
  for (const src of Object.values(crudas)) {
    for (const m of src.matchAll(new RegExp(`(?<![\\w-])${prop}:\\s*([^;}"']+)`, 'g'))) {
      const v = norm(m[1])
      if (!LIBRE.test(v)) out.add(v)
    }
  }
  return [...out].sort()
}

const lista = JSON.parse(permitidos) as { radios: string[]; sombras: string[] }

describe('tokens de radios y sombras', () => {
  it('border-radius literal solo si está permitido (y la lista no guarda valores que ya no existen)', () => {
    expect(literales('border-radius')).toEqual([...lista.radios].sort())
  })
  it('box-shadow literal solo si está permitido (y la lista no guarda valores que ya no existen)', () => {
    expect(literales('box-shadow')).toEqual([...lista.sombras].sort())
  })
})
