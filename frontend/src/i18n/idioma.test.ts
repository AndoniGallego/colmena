import { describe, expect, it } from 'vitest'
import { etiquetaIntl, normalizarPreferencia, resolverIdioma } from './idioma'

describe('resolverIdioma', () => {
  it('con preferencia fija gana la preferencia', () => {
    expect(resolverIdioma('es', ['en-US'])).toBe('es')
    expect(resolverIdioma('en', ['es-AR'])).toBe('en')
  })
  it('en automático toma el primer idioma del navegador que conoce', () => {
    expect(resolverIdioma('auto', ['es-AR', 'en'])).toBe('es')
    expect(resolverIdioma('auto', ['en-GB', 'es'])).toBe('en')
    expect(resolverIdioma('auto', ['fr-FR', 'ES', 'en'])).toBe('es')
  })
  it('en automático, sin ninguno conocido, cae en inglés', () => {
    expect(resolverIdioma('auto', ['fr-FR', 'de'])).toBe('en')
    expect(resolverIdioma('auto', [])).toBe('en')
  })
})

describe('normalizarPreferencia', () => {
  it('acepta solo los valores conocidos y si no, automático', () => {
    expect(normalizarPreferencia('es')).toBe('es')
    expect(normalizarPreferencia('en')).toBe('en')
    expect(normalizarPreferencia('auto')).toBe('auto')
    expect(normalizarPreferencia('fr')).toBe('auto')
    expect(normalizarPreferencia(null)).toBe('auto')
  })
})

describe('etiquetaIntl', () => {
  it('da la etiqueta regional que usan las fechas y números', () => {
    expect(etiquetaIntl('es')).toBe('es-AR')
    expect(etiquetaIntl('en')).toBe('en-US')
  })
})
