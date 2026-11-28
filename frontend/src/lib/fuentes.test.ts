import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { lugares, resumenIndice } from './fuentes'

const indexHtml = readFileSync(new URL('../../index.html', import.meta.url).pathname, 'utf8')
const mainTs = readFileSync(new URL('../main.ts', import.meta.url).pathname, 'utf8')

describe('tipografía local (sin Google Fonts)', () => {
  it('index.html no referencia fonts.googleapis ni fonts.gstatic', () => {
    expect(indexHtml).not.toMatch(/fonts\.googleapis/)
    expect(indexHtml).not.toMatch(/fonts\.gstatic/)
  })

  it('main.ts importa las tres familias @fontsource-variable', () => {
    expect(mainTs).toMatch(/@fontsource-variable\/bricolage-grotesque/)
    expect(mainTs).toMatch(/@fontsource-variable\/instrument-sans/)
    expect(mainTs).toMatch(/@fontsource-variable\/jetbrains-mono/)
  })
})


describe('lugares', () => {
  it('cuenta lugares', () => {
    expect(lugares(1)).toBe('Buscó en 1 lugar')
    expect(lugares(3)).toBe('Buscó en 3 lugares')
  })
})

describe('resumenIndice', () => {
  const base = { indexados: 93, tamano_mb: 24.3, ultima_actualizacion: '2026-11-01T10:00:00Z', actualizando: false }
  it('resume sesiones, tamaño y antigüedad', () => {
    expect(resumenIndice(base, 'hace 2 min')).toBe('93 sesiones · 24 MB · actualizado hace 2 min')
    expect(resumenIndice({ ...base, indexados: 1, tamano_mb: 0.4 }, 'recién')).toBe('1 sesión · 0,4 MB · actualizado recién')
    expect(resumenIndice({ ...base, actualizando: true }, 'hace 2 min')).toBe('93 sesiones · 24 MB · actualizando…')
  })
  it('avisa cuando está vacío o armándose', () => {
    expect(resumenIndice({ ...base, indexados: 0 }, '')).toBe('Todavía no hay nada indexado')
    expect(resumenIndice({ ...base, indexados: 0, actualizando: true }, '')).toBe('Armando el índice…')
  })
})
