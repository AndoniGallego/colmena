import { afterEach, describe, expect, it } from 'vitest'
import type { Paso } from '../api/types'
import { i18n } from '../i18n'
import { pasoEnPalabras } from './notchPaso'

const her = (herramienta: string, texto: string): Paso => ({ texto, fuente: 'herramienta', herramienta })

afterEach(() => {
  i18n.global.locale.value = 'es'
})

describe('pasoEnPalabras', () => {
  it('traduce cada herramienta a un verbo', () => {
    expect(pasoEnPalabras(her('Bash', 'make test'), 'x', 0).texto).toBe('corre make test')
    expect(pasoEnPalabras(her('Edit', '/a/b/LoginController.php'), 'x', 0).texto).toBe('edita LoginController.php')
    expect(pasoEnPalabras(her('Read', '/a/b/c.ts'), 'x', 0).texto).toBe('lee c.ts')
    expect(pasoEnPalabras(her('Grep', 'TODO'), 'x', 0).texto).toBe('busca TODO')
    expect(pasoEnPalabras(her('Task', 'algo'), 'x', 0).texto).toBe('delegó a un agente')
    expect(pasoEnPalabras(her('WebSearch', 'q'), 'x', 0).texto).toBe('lee una web')
    expect(pasoEnPalabras(her('mcp__atlassian__getJiraIssue', 'PS9-1'), 'x', 0).texto).toBe('usa atlassian')
    expect(pasoEnPalabras(her('Frobnicar', 'x'), 'x', 0).texto).toBe('usa Frobnicar')
  })

  it('un plan trae avance y falla', () => {
    const r = pasoEnPalabras({ texto: 'Armar el test', fuente: 'plan', avance: '3/5', falla: true }, 'x', 0)
    expect(r).toEqual({ texto: 'Armar el test', avance: '3/5', falla: true })
  })

  it('suma los agentes y sin paso usa la línea', () => {
    expect(pasoEnPalabras(her('Bash', 'ls'), 'x', 2).texto).toMatch(/· 2 agentes$/)
    expect(pasoEnPalabras(null, 'Armando algo', 1).texto).toBe('Armando algo · 1 agente')
    expect(pasoEnPalabras(null, 'Armando algo', 0)).toEqual({ texto: 'Armando algo', avance: null, falla: false })
  })

  it('en inglés', () => {
    i18n.global.locale.value = 'en'
    expect(pasoEnPalabras(her('Bash', 'make test'), 'x', 0).texto).toBe('runs make test')
    expect(pasoEnPalabras(her('Edit', '/a/b/LoginController.php'), 'x', 0).texto).toBe('edits LoginController.php')
    expect(pasoEnPalabras(her('Bash', 'ls'), 'x', 2).texto).toBe('runs ls · 2 agents')
  })
})
