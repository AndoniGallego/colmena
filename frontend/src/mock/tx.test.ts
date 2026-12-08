import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { i18n } from '../i18n'
import { resolverIdioma } from '../i18n/idioma'
import { restosDeCastellano, restosDeIngles, textosDe } from './controlIdioma'
import { recargarAlCambiarIdioma, tx } from './tx'

afterEach(() => {
  i18n.global.locale.value = 'es'
})

describe('tx', () => {
  it('devuelve el texto según el idioma activo', () => {
    i18n.global.locale.value = 'es'
    expect(tx('Hola', 'Hello')).toBe('Hola')
    i18n.global.locale.value = 'en'
    expect(tx('Hola', 'Hello')).toBe('Hello')
  })

  it('un navegador en otro idioma resuelve a inglés', () => {
    expect(resolverIdioma('auto', ['fr-FR'])).toBe('en')
  })
})

describe('recargarAlCambiarIdioma', () => {
  it('recarga una vez al cambiar el idioma', async () => {
    const recargar = vi.fn()
    const stop = recargarAlCambiarIdioma(recargar)
    i18n.global.locale.value = 'en'
    await nextTick()
    expect(recargar).toHaveBeenCalledTimes(1)
    stop()
  })

  it('no recarga si el idioma no cambia', async () => {
    const recargar = vi.fn()
    const stop = recargarAlCambiarIdioma(recargar)
    await nextTick()
    expect(recargar).not.toHaveBeenCalled()
    stop()
  })
})

describe('controlIdioma', () => {
  it('restosDeCastellano marca solo lo castellano', () => {
    expect(restosDeCastellano(['Sesión lista', 'Session ready'])).toEqual(['Sesión lista'])
  })
  it('restosDeIngles marca solo lo inglés', () => {
    expect(restosDeIngles(['Fix the bug', 'Arreglá el error'])).toEqual(['Fix the bug'])
  })
  it('permitidos excluye coincidencias', () => {
    expect(restosDeCastellano(['Sesión lista'], [/^Sesión/])).toEqual([])
  })
  it('textosDe recorre objetos y arrays', () => {
    expect(textosDe({ a: ['x', { b: 'y' }], n: 1 })).toEqual(['x', 'y'])
  })
})

describe('tx en los mocks', () => {
  it('ningún tx recibe el mismo literal en los dos idiomas', () => {
    const q = String.raw`(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"|`+'`([^`$]*)`'+String.raw`)`
    const re = new RegExp(String.raw`\btx\(\s*${q}\s*,\s*${q}\s*,?\s*\)`, 'g')
    const iguales: string[] = []
    const fuentes = import.meta.glob(['./*.ts', '!./*.test.ts', '!./tx.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
    for (const [f, src] of Object.entries(fuentes)) {
      for (const m of src.matchAll(re)) {
        const es = m[1] ?? m[2] ?? m[3]
        const en = m[4] ?? m[5] ?? m[6]
        if (es === en) iguales.push(`${f}: ${m[0]}`)
      }
    }
    expect(iguales).toEqual([])
  })
})
